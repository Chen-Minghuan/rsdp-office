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

const h3 = { protocol: 'office-minimax-v1', op: 'edit', body: {
  model: 'MiniMax-H3-Image', prompt: 'test', images: [{ image_url: 'data:image/png;base64,AAAA' }],
  n: 1, size: '1536x1024', output_format: 'png', response_format: 'b64_json',
} }
const minimax = { url: '/minimax/v1/chat/completions', input: { model: 'office-h3-native' } }

test('H3 uses only its official endpoint, selected model and explicit response fields', async () => {
  for (const [alias, name] of [['office-h3-native', 'MiniMax-H3-Image'], ['office-h3-fast-native', 'MiniMax-H3-Image-Highspeed']]) {
    const edit = structuredClone(h3)
    edit.body.callback_url = 'https://unused.invalid'
    const result = await simulate(edit, { ...minimax, input: { model: alias }, headers: { cookie: 'unused' },
      reply: { request_id: 'req.h3-1', data: [{ b64_json: 'AQID', url: 'unused' }], extra: 'sensitive' } })
    assert.equal(result.status, 200)
    assert.equal(result.data.model, alias)
    assert.equal(result.calls.length, 1)
    const [call] = result.calls
    assert.equal(call.method, 'POST')
    assert.equal(call.url, 'https://api.minimax.cn/v1/images/edits')
    assert.equal(call.redirect, 'error')
    assert.deepEqual(call.headers, { Authorization: auth, 'Content-Type': 'application/json' })
    assert.deepEqual(JSON.parse(call.body), { ...h3.body, model: name })
    assert.deepEqual(result.native, { request_id: 'req.h3-1', data: [{ b64_json: 'AQID' }] })
  }
})

test('H3 and DashScope paths, aliases and operations are not interchangeable', async () => {
  for (const [operation, options] of [
    [h3, { input: minimax.input }], [generate, { url: minimax.url }],
    [generate, minimax], [h3, {}], [h3, { ...minimax, input: { model: h3.body.model } }],
    [{ ...h3, protocol }, minimax], [{ ...h3, op: 'poll' }, minimax],
  ]) {
    const result = await simulate(operation, options)
    assert.equal(result.status, 400)
    assert.equal(result.calls.length, 0)
  }
})

test('H3 blocks arbitrary image URLs, unsupported parameters and out-of-bounds payloads', async () => {
  for (const fields of [
    { images: [] }, { images: Array(4).fill(h3.body.images[0]) }, { images: [{ image_url: 'https://unused.invalid' }] },
    { images: [{ image_url: 'data:image/jpeg;base64,AAAA' }] }, { images: [{ image_url: 'data:image/png;base64,***' }] },
    { prompt: ' ' }, { prompt: '题'.repeat(32001) }, { n: 2 }, { size: '1024x1024' },
    { model }, { output_format: 'jpeg' }, { response_format: 'url' },
  ]) {
    const result = await simulate({ ...h3, body: { ...h3.body, ...fields } }, minimax)
    assert.equal(result.status, 400)
    assert.equal(result.calls.length, 0)
  }
})

test('H3 upstream failures and invalid images return only a status without retries', async () => {
  for (const [options, status] of [
    [{ fail: true }, 502], [{ status: 302 }, 502],
    [{ status: 429, reply: { message: 'sensitive upstream error' } }, 429],
    [{ reply: { data: [{ error: 'failed', b64_json: 'AQID' }] } }, 502],
    [{ reply: { data: [{ b64_json: 'https://unused.invalid' }] } }, 502],
  ]) {
    const result = await simulate(h3, { ...minimax, ...options })
    assert.equal(result.status, 200)
    assert.equal(result.calls.length, 1)
    assert.deepEqual(result.native, { officeStatus: status })
  }
})
