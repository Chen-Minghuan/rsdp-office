import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'

// This private provider accepts only the three operations used by Office.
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

function operation(input) {
  const { messages, stream } = input
  const model = aliases.get(input.model)
  check(model)
  check(stream === false || stream === undefined)
  check(Array.isArray(messages) && messages.length === 1 && messages[0].role === 'user')
  let text = messages[0].content
  if (Array.isArray(text) && text.length === 1 && text[0].type === 'text') text = text[0].text
  check(typeof text === 'string')
  const { protocol, op, body, taskId } = JSON.parse(text)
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

async function forward({ path, payload, asyncImage }, authorization, send) {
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

export async function handle(req, res, send = fetch) {
  const reply = (status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify(body))
  }
  if (req.method === 'GET' && req.url === '/healthz') return reply(200, { ok: true })
  if (req.method !== 'POST' || req.url !== '/v1/chat/completions') return reply(404, {})
  try {
    const token = req.headers.authorization
    if (!/^Bearer [A-Za-z0-9._~+/=-]{1,512}$/.test(token)) throw new Invalid(401)
    if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'])) throw new Invalid(415)
    if (Number(req.headers['content-length']) > maxInput) throw new Invalid(413)
    const input = await readJson(req.iterator({ destroyOnReturn: false }), maxInput)
    const data = await forward(operation(input), token, send)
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
