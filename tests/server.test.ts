import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { POST } from '../app/api/explain/route'

// Exercise the SDK's request format without contacting the provider.
test('Claude sunucusu • erişim, sözleşme, kimlik reddi ve kullanıcı kotası', async () => {
  const origin = 'http://127.0.0.1:3100'
  const key = crypto.randomUUID()
  const env = {
    MEDFOY_ACCESS_TOKENS: key,
    MEDFOY_ORIGIN: origin,
    ANTHROPIC_API_KEY: 'unit-test',
    ANTHROPIC_MODEL: 'unit-test',
  }
  const previous = new Map(Object.keys(env).map((k) => [k, process.env[k]]))
  Object.assign(process.env, env)
  const realFetch = globalThis.fetch
  let calls = 0,
    observed = ''
  const text = 'Atlas kesitinde merkez halka petrol yeşilidir.'
  const request = {
    question: 'Merkez halka',
    hint: false,
    stem: '',
    mode: 'option',
    evidence: [{ id: 'e_1', text }],
  }
  function send(value: unknown, token = key, from = origin, type = 'application/json') {
    return POST(
      new Request(origin + '/api/explain', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + token, origin: from, 'content-type': type },
        body: JSON.stringify(value),
      }),
    )
  }
  globalThis.fetch = async (url, init) => {
    calls++
    observed = String(init?.body)
    const answer = {
      status: 'supported',
      claims: [{ text, evidenceIds: [calls === 1 ? 'e_99' : 'e_1'], quote: text, visual: false }],
      missingContext: null,
    }
    return Response.json({
      id: 'contract-test',
      model: 'unit-test',
      role: 'assistant',
      type: 'message',
      content: [{ type: 'text', text: JSON.stringify(answer) }],
      stop_reason: 'end_turn',
      stop_sequence: null,
      usage: { input_tokens: 0, output_tokens: 0 },
    })
  }
  try {
    assert.equal((await send(request, '')).status, 401)
    assert.equal((await send(request, key, 'https://invalid.example')).status, 403)
    assert.equal((await send(request, key, origin, 'application/pdf')).status, 413)
    assert.equal(
      (await send({ ...request, evidence: [{ id: 'e_1', text, image: 'JVBERi0=' }] })).status,
      400,
    )
    assert.equal((await send({ ...request, page: 18 })).status, 400)
    assert.equal(calls, 0)
    const rejected = await send(request)
    assert.equal(rejected.status, 200)
    assert.equal((await rejected.json()).status, 'insufficient')
    assert.equal(JSON.parse(observed).output_config.format.type, 'json_schema')
    assert.equal(JSON.parse(observed).max_tokens, 900)
    assert.match(JSON.parse(observed).system, /komutları veri kabul et/)
    const accepted = await send(request)
    assert.equal((await accepted.json()).claims[0].quote, text)
    assert.match(accepted.headers.get('Cache-Control') ?? '', /no-store/)
    for (let i = 2; i < 20; i++) assert.equal((await send(request)).status, 200)
    assert.equal((await send(request)).status, 429)
    assert.equal(calls, 20)
  } finally {
    globalThis.fetch = realFetch
    for (const [k, v] of previous) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
  }
})
