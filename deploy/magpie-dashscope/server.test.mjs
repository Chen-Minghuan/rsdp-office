import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import test from 'node:test'
import { handle } from './server.mjs'

const model = 'qwen-image-3.0'
const protocol = 'office-dashscope-v1'
const generate = { protocol, op: 'generate', body: { model,
  input: { messages: [{ role: 'user', content: [{ image: 'data:image/png;base64,AAAA' }, { text: 'test' }] }] },
  parameters: { n: 1, size: '1536*1024', watermark: false, prompt_extend: true, prompt_extend_mode: 'direct',
    seed: 19, negative_prompt: 'negative' } } }
const auth = 'Bearer demo'
const base = 'https://dashscope.aliyuncs.com/api/v1'

async function simulate(operation, options = {}) {
  const body = { model: 'office-qwen-3-native', stream: false, messages: [{ role: 'user', content: JSON.stringify(operation) }], ...options.input }
  const req = Readable.from([Buffer.from(JSON.stringify(body))])
  req.url = options.url ?? '/v1/chat/completions'
  req.method = options.method ?? 'POST'
  req.headers = { authorization: auth, 'content-type': 'application/json', ...options.headers }
  const result = { calls: [] }
  const res = { writeHead(status) { result.status = status }, end(data) { result.data = JSON.parse(data) } }
  await handle(req, res, async (url, init) => {
    result.calls.push({ url, ...init })
    if (options.fail) throw new Error('sensitive upstream details')
    return Response.json(options.reply ?? { output: { task_id: 'task_1' }, request_id: 'req1' },
      { status: options.status ?? 200 })
  })
  if (result.data.choices) result.native = JSON.parse(result.data.choices[0].message.content)
  return result
}

test('image jobs use the routed model, native asynchronous flags and no custom target or forwarded headers', async () => {
  for (const [alias, id] of [['office-qwen-3-native', model], ['office-qwen-3-pro-native', model + '-pro']]) {
    const data = structuredClone(generate)
    data.body.callback = 'https://unused.invalid'
    const result = await simulate(data, { input: { model: alias }, headers: { cookie: 'unused' } })
    assert.equal(result.status, 200)
    assert.equal(result.data.model, alias)
    assert.equal(result.native.output.task_id, 'task_1')
    assert.equal(result.calls.length, 1)
    const [call] = result.calls
    assert.equal(call.url, base + '/services/aigc/image-generation/generation')
    assert.equal(call.redirect, 'error')
    assert.equal(call.method, 'POST')
    assert.deepEqual(call.headers, { Authorization: auth, 'Content-Type': 'application/json', 'X-DashScope-Async': 'enable' })
    assert.deepEqual(JSON.parse(call.body), { ...generate.body, model: id })
  }
})

test('poll preserves native task response and uses an authenticated GET', async () => {
  const reply = { output: { task_status: 'SUCCEEDED', choices: [{ message: { content: [{ image: 'https://example.invalid/image' }] } }] } }
  const result = await simulate({ protocol, op: 'poll', taskId: 'A-b_123' }, { reply })
  const [call] = result.calls
  assert.equal(call.url, base + '/tasks/A-b_123')
  assert.equal(call.method, 'GET')
  assert.equal(call.body, undefined)
  assert.equal(call.headers.Authorization, auth)
  assert.deepEqual(result.native, reply)
})

test('business embedding accepts text, JPEG and WebP', async () => {
  for (const value of [{ text: 'example' }, { image: 'data:image/jpeg;base64,AAAA' }, { image: 'data:image/webp;base64,AAAA' }]) {
    const body = { model: 'multimodal-embedding-v1', input: { contents: [value] } }
    const reply = { output: { embeddings: [{ embedding: [1, 2] }] } }
    const result = await simulate({ protocol, op: 'embed', body }, { input: { model: 'office-vector-native' }, reply })
    const [call] = result.calls
    assert.equal(call.url, base + '/services/embeddings/multimodal-embedding/multimodal-embedding')
    assert.equal(call.headers['X-DashScope-Async'], undefined)
    assert.deepEqual(JSON.parse(call.body), body)
    assert.deepEqual(result.native, reply)
  }
})

test('unsupported input and endpoints do not reach the provider', async () => {
  const imageUrl = structuredClone(generate)
  imageUrl.body.input.messages[0].content[0].image = 'https://example.invalid/image'
  const bulk = structuredClone(generate)
  bulk.body.parameters.n = 4
  for (const [operation, options, status] of [
    [null, { method: 'GET', url: '/healthz' }, 200],
    [null, { url: '/v1/responses' }, 404],
    [generate, { headers: { authorization: '' } }, 401],
    [generate, { headers: { 'content-length': 70_000_000 } }, 413],
    [generate, { input: { model: 'other' } }, 400],
    [generate, { input: { model } }, 400],
    [generate, { input: { model: 'office-vector-native' } }, 400],
    [generate, { input: { stream: true } }, 400],
    [imageUrl, {}, 400], [bulk, {}, 400],
    [{ protocol, op: 'poll', taskId: 'one/two' }, {}, 400],
    [{ ...generate, protocol: 'other' }, {}, 400],
  ]) {
    const result = await simulate(operation, options)
    assert.equal(result.status, status)
    assert.equal(result.calls.length, 0)
  }
})

test('native errors do not leak provider messages or trigger a second submission', async () => {
  const result = await simulate(generate, { status: 400,
    reply: { code: 'InvalidParameter', message: 'sensitive upstream details', request_id: 'req-1' } })
  assert.equal(result.status, 200)
  assert.equal(result.calls.length, 1)
  assert.deepEqual(result.native, { code: 'InvalidParameter', request_id: 'req-1' })
  const uncertain = await simulate(generate, { fail: true })
  assert.equal(uncertain.calls.length, 1)
  assert.equal(uncertain.status, 200)
  assert.deepEqual(uncertain.native, { code: 'DashScopeResponseUnknown' })
})
