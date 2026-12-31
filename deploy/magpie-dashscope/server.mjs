import { createServer } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'

// Each private provider has a separate path, model list and fixed upstream.
// Magpie supplies both the selected model and the upstream Bearer credential.
const base = 'https://dashscope.aliyuncs.com/api/v1'
const images = new Set(['qwen-image-3.0', 'qwen-image-3.0-pro'])
const embedding = 'multimodal-embedding-v1'
// Magpie chooses /images or /embeddings for native model names. These
// adapter aliases keep the outer transport on the chat endpoint.
const aliases = new Map([
  ['office-qwen-3-native', 'qwen-image-3.0'],
  ['office-qwen-3-pro-native', 'qwen-image-3.0-pro'],
  ['office-vector-native', embedding],
])
const h3Aliases = new Map([
  ['office-h3-native', 'MiniMax-H3-Image'],
  ['office-h3-fast-native', 'MiniMax-H3-Image-Highspeed'],
])
const maxInput = 64 * 1024 * 1024

class Invalid extends Error {
  constructor(status = 400) {
    super('Invalid Office request')
    this.status = status
  }
}

function check(valid) {
  if (!valid) throw new Invalid()
}

async function readJson(stream, limit) {
  let size = 0
  const chunks = []
  for await (const chunk of stream) {
    size += chunk.length
    if (size > limit) throw new Invalid(413)
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks, size).toString('utf8'))
}

function part(item, formats) {
  if (typeof item?.text === 'string' && item.text.trim()) return { text: item.text }
  const image = item?.image
  check(typeof image === 'string' && formats.some(type => image.startsWith('data:image/' + type + ';base64,')))
  check(/^[\w+/]+={0,2}$/.test(image.slice(image.indexOf(',') + 1)))
  return { image }
}

function envelope(input) {
  const { messages, stream } = input
  check(stream === false || stream === undefined)
  check(Array.isArray(messages) && messages.length === 1 && messages[0].role === 'user')
  let text = messages[0].content
  if (Array.isArray(text) && text.length === 1 && text[0].type === 'text') text = text[0].text
  check(typeof text === 'string')
  return JSON.parse(text)
}

function operation(input) {
  const model = aliases.get(input.model)
  check(model)
  const { protocol, op, body, taskId } = envelope(input)
  check(protocol === 'office-dashscope-v1')
  if (op === 'embed') {
    const items = body?.input?.contents
    check(model === embedding && body?.model === embedding && Array.isArray(items) && items.length === 1)
    return { path: '/services/embeddings/multimodal-embedding/multimodal-embedding',
      payload: { model, input: { contents: [part(items[0], ['jpeg', 'webp'])] } } }
  }
  check(images.has(model))
  if (op === 'poll') {
    check(typeof taskId === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(taskId))
    return { path: '/tasks/' + taskId }
  }
  check(op === 'generate' && images.has(body?.model))
  const user = body.input?.messages
  check(Array.isArray(user) && user.length === 1 && user[0].role === 'user')
  const inputParts = user[0].content
  check(Array.isArray(inputParts) && inputParts.length >= 2 && inputParts.length <= 4)
  const content = inputParts.map(value => part(value, ['png']))
  check(content.at(-1).text && content.slice(0, -1).every(value => value.image))
  const options = body.parameters
  check(options?.n === 1 && options.size === '1536*1024' && typeof options.prompt_extend === 'boolean')
  const parameters = { n: 1, size: options.size, watermark: false, prompt_extend: options.prompt_extend }
  if (parameters.prompt_extend) parameters.prompt_extend_mode = 'direct'
  if (options.seed != null) {
    check(Number.isInteger(options.seed) && options.seed >= 0 && options.seed <= 2147483647)
    parameters.seed = options.seed
  }
  if (typeof options.negative_prompt === 'string') parameters.negative_prompt = options.negative_prompt
  return { path: '/services/aigc/image-generation/generation', asyncImage: true,
    payload: { model, input: { messages: [{ role: 'user', content }] }, parameters } }
}

function edit(input) {
  const model = h3Aliases.get(input.model)
  check(model)
  const { protocol, op, body } = envelope(input)
  check(protocol === 'office-minimax-v1' && op === 'edit' && [...h3Aliases.values()].includes(body?.model))
  check(body.n === 1 && body.size === '1536x1024' && body.output_format === 'png' && body.response_format === 'b64_json')
  const prompt = body.prompt
  check(typeof prompt === 'string' && prompt.length <= 64_000 && prompt.trim() && [...prompt].length <= 32_000)
  check(Array.isArray(body.images) && body.images.length >= 1 && body.images.length <= 3)
  const images = body.images.map(item => ({
    image_url: part({ image: item?.image_url }, ['png']).image,
  }))
  return { model, prompt, images, n: 1, size: '1536x1024', output_format: 'png', response_format: 'b64_json' }
}

// H3 may wait more than five minutes for headers. Use one HTTPS request with
// no redirect handling and an explicit deadline inside the Java client's 615s.
function sendEdit(url, { headers, method, signal, body }) {
  return new Promise((resolve, reject) => {
    const req = httpsRequest(url, { headers, method, signal }, response => {
      resolve({ status: response.statusCode, body: response })
    })
    req.once('error', reject)
    req.end(body)
  })
}

async function forwardEdit(payload, authorization, send = sendEdit) {
  try {
    const response = await send('https://api.minimax.cn/v1/images/edits', {
      method: 'POST', headers: { Authorization: authorization, 'Content-Type': 'application/json' },
      redirect: 'error', signal: AbortSignal.timeout(605_000), body: JSON.stringify(payload),
    })
    if (response.status !== 200) {
      response.body?.destroy?.()
      return { officeStatus: response.status >= 400 && response.status < 600 ? response.status : 502 }
    }
    const raw = await readJson(response.body, 28_000_000)
    const first = raw.data?.[0]
    check(!raw.error && Array.isArray(raw.data) && raw.data.length === 1 && !first?.error)
    check(typeof first?.b64_json === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(first.b64_json))
    const result = { data: [{ b64_json: first.b64_json }] }
    if (typeof raw.request_id === 'string' && /^[\w./:-]{1,160}$/.test(raw.request_id)) result.request_id = raw.request_id
    return result
  } catch {
    return { officeStatus: 502 }
  }
}

async function forward({ path, payload, asyncImage }, authorization, send = fetch) {
  const headers = { Authorization: authorization, 'Content-Type': 'application/json' }
  if (asyncImage) headers['X-DashScope-Async'] = 'enable'
  // A timeout may follow a successful billable submission. Return native errors
  // as completion data so a chat gateway does not retry or switch providers.
  try {
    const response = await send(base + path, {
      method: payload ? 'POST' : 'GET', headers, body: JSON.stringify(payload),
      redirect: 'error', signal: AbortSignal.timeout(90_000),
    })
    const data = await readJson(response.body, 2 * 1024 * 1024)
    if (response.ok && !data.code && data.output) return data
    const error = { code: 'DashScopeError' }
    if (typeof data.code === 'string' && /^[\w.-]{1,96}$/.test(data.code)) error.code = data.code
    if (typeof data.request_id === 'string' && /^[\w-]{1,128}$/.test(data.request_id)) error.request_id = data.request_id
    return error
  } catch {
    return { code: 'DashScopeResponseUnknown' }
  }
}

export async function handle(req, res, send) {
  const reply = (status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify(body))
  }
  if (req.method === 'GET' && req.url === '/healthz') return reply(200, { ok: true })
  const minimax = req.url === '/minimax/v1/chat/completions'
  if (req.method !== 'POST' || (!minimax && req.url !== '/v1/chat/completions')) return reply(404, {})
  try {
    const token = req.headers.authorization
    if (!/^Bearer [A-Za-z0-9._~+/=-]{1,512}$/.test(token)) throw new Invalid(401)
    if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'])) throw new Invalid(415)
    if (Number(req.headers['content-length']) > maxInput) throw new Invalid(413)
    const input = await readJson(req.iterator({ destroyOnReturn: false }), maxInput)
    const data = minimax ? await forwardEdit(edit(input), token, send) : await forward(operation(input), token, send)
    reply(200, { id: 'chatcmpl-' + randomUUID(), object: 'chat.completion',
      created: Math.floor(Date.now() / 1000), model: input.model,
      choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify(data) } }] })
  } catch (error) {
    req.resume()
    reply(error instanceof Invalid ? error.status : 400, { error: { message: 'Invalid Office request' } })
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = createServer({ requestTimeout: 60_000 }, (req, res) => handle(req, res))
  // Node is PID 1 here. Drain active requests on Compose shutdown, even on Alpine.
  process.once('SIGTERM', () => server.close())
  server.listen(8787, '0.0.0.0')
}
