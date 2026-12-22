import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Given, Then, When } from '@cucumber/cucumber';
import type { Conversation, DocumentSummary } from '@app/shared';
import type { AppWorld } from './world.js';
import { embed as embedWords } from './world.js';

const fixture = async (name: string) => new Uint8Array(await readFile(new URL(`../../test/fixtures/files/${name}`, import.meta.url)));
const same = (text: string) => text.replace(/\s+/g, ' ');

// ---- people
Given('I am signed in', async function (this: AppWorld) { await this.signUp('me'); });
Given('{string} is signed in', async function (this: AppWorld, name: string) { await this.signUp(name); });
When('{string} signs out', async function (this: AppWorld, name: string) {
  assert.equal((await this.call('POST', '/auth/logout', undefined, name)).status, 204);
});

// ---- documents
async function uploaded(this: AppWorld, name: string, content: string) {
  const reply = await this.upload(name, content);
  assert.equal(reply.status, 201, reply.raw);
  assert.equal((await this.document(name)).status, 'ready');
}
Given('I have uploaded {string} containing {string}', uploaded);
Given('I have uploaded {string} containing:', uploaded);
Given('{string} has uploaded {string} containing {string}', async function (this: AppWorld, who: string, name: string, content: string) {
  this.current = who;
  await uploaded.call(this, name, content);
});
Given('I have uploaded the fixture {string}', async function (this: AppWorld, name: string) {
  const reply = await this.upload(name, await fixture(name));
  assert.equal(reply.status, 201, reply.raw);
  const document = await this.document(name);
  assert.equal(document.status, 'ready', document.failure ?? '');
});
Given('I have started uploading {string} containing {string}', async function (this: AppWorld, name: string, content: string) {
  assert.equal((await this.upload(name, content, { wait: false })).status, 201);
});
When('I upload {string} containing {string}', async function (this: AppWorld, name: string, content: string) { await this.upload(name, content); });
When('I upload {string} containing {string} and keep both', async function (this: AppWorld, name: string, content: string) {
  await this.upload(name, content, { keepBoth: true });
});
When('I upload the fixture {string}', async function (this: AppWorld, name: string) { await this.upload(name, await fixture(name)); });
When('I replace {string} with {string}', async function (this: AppWorld, name: string, content: string) {
  const reply = await this.upload(name, content, { replaces: name });
  assert.equal(reply.status, 201, reply.raw);
});
When('I replace {string} with an unreadable file', async function (this: AppWorld, name: string) {
  const reply = await this.upload('policy.pdf', await fixture('scanned.pdf'), { replaces: name });
  assert.equal(reply.status, 201, reply.raw);
});
When('I restore the previous version of {string}', async function (this: AppWorld, name: string) {
  const reply = await this.call('POST', `/documents/${this.me.documents.get(name)}/restore`);
  assert.equal(reply.status, 200, reply.raw);
});
When('I delete {string}', async function (this: AppWorld, name: string) {
  assert.equal((await this.call('DELETE', `/documents/${this.me.documents.get(name)}`)).status, 204);
});
Given('processing is paused', function (this: AppWorld) { this.worker.paused = true; });
When('processing resumes', async function (this: AppWorld) { this.worker.paused = false; await this.worker.idle(); });

Then('I have {int} documents', async function (this: AppWorld, count: number) {
  assert.equal((await this.call<DocumentSummary[]>('GET', '/documents')).body.length, count);
});
Then('I am asked whether it replaces {string}', function (this: AppWorld, name: string) {
  assert.equal(this.last.status, 409);
  assert.equal(this.errorCode, 'possible_new_version');
  assert.match(this.last.raw, new RegExp(`"name":"${name}"`));
});
Then('the document is ready', async function (this: AppWorld) {
  assert.equal((await this.call<DocumentSummary[]>('GET', '/documents')).body[0]?.status, 'ready');
});
Then('page {int} is listed as unreadable', async function (this: AppWorld, page: number) {
  assert.deepEqual((await this.call<DocumentSummary[]>('GET', '/documents')).body[0]?.pagesWithoutText, [page]);
});
Then('{string} is shown as failed with a reason', async function (this: AppWorld, name: string) {
  const document = await this.document(name);
  assert.equal(document.status, 'failed');
  assert.ok(document.failure);
  assert.ok(document.canRestorePrevious);
});
Then('the upload ends as failed or refused with a reason mentioning {string}', async function (this: AppWorld, reason: string) {
  const { body } = await this.call<DocumentSummary[]>('GET', '/documents');
  const message = this.last.status === 201 ? body[0]?.failure : this.last.raw;
  if (this.last.status === 201) assert.equal(body[0]?.status, 'failed');
  else assert.equal(this.last.status, 415);
  assert.match(message ?? '', new RegExp(reason, 'i'));
});
Then('{string} is marked as containing text aimed at an AI', async function (this: AppWorld, name: string) {
  assert.equal((await this.document(name)).hasAiDirectedText, true);
});

// ---- the model
Given('the model claims {string} quoting {string}', function (this: AppWorld, text: string, quote: string) { this.model.claims.push({ text, quote }); });
Given('the model claims {string} quoting {string} from source {string}', function (this: AppWorld, text: string, quote: string, source: string) {
  this.model.claims.push({ text, quote, source });
});
Given('the model claims {string} quoting the line about {string}', function (this: AppWorld, text: string, word: string) {
  this.model.claims.push({ text, quote: (prompt) => prompt.split('\n').find((l) => l.includes(word) && !l.startsWith('Question')) ?? 'missing' });
});
Given('the support check rejects {string}', function (this: AppWorld, text: string) { this.model.rejected.add(text); });
Given('the support check fails', function (this: AppWorld) { this.model.checkFails = true; });
Given('no model is configured', async function (this: AppWorld) {
  await this.stop();
  this.modelConfigured = false;
  await this.start();
});
Given('{string} is replaced with {string} while the model is answering', function (this: AppWorld, name: string, content: string) {
  this.model.whileAnswering = async () => { await this.upload(name, content, { replaces: name }); };
});
Given('{string} is deleted while the model is answering', function (this: AppWorld, name: string) {
  this.model.whileAnswering = async () => { assert.equal((await this.call('DELETE', `/documents/${this.me.documents.get(name)}`)).status, 204); };
});
Then('the model was sent {string}', function (this: AppWorld, text: string) { assert.ok(same(this.model.everythingSent).includes(text)); });
Then('the model was not sent {string}', function (this: AppWorld, text: string) {
  assert.ok(!same(this.model.everythingSent).toLowerCase().includes(text.toLowerCase()));
});
Then('the model was sent a single line containing {string} and {string}', function (this: AppWorld, a: string, b: string) {
  const lines = this.model.everythingSent.split('\n').filter((l) => l.includes(a));
  assert.ok(lines.some((l) => l.includes(b)), `lines with "${a}": ${lines.join('\n') || 'none'}`);
});
Then('no text from {string} was sent to the model', function (this: AppWorld, _name: string) {
  assert.ok(!/98,000|Moreau earns/.test(this.model.everythingSent));
});
Then('the document text was sent only as untrusted source data', function (this: AppWorld) {
  const draft = this.model.sent.find((r) => r.task === 'answer');
  assert.match(draft?.user ?? '', /<source-(\w+) [^>]*>\n[^<]*already paid[^<]*<\/source-\1>/);
  assert.match(draft?.system ?? '', /untrusted/);
});
Then('the system prompt does not contain {string}', function (this: AppWorld, text: string) {
  assert.ok(this.model.sent.every((r) => !r.system.includes(text)));
});

// ---- asking
When('I ask {string}', async function (this: AppWorld, question: string) { await this.ask(question); });
Then('asking {string} does not send {string} to the model', assertNotSent);
Given('I have asked {string}', async function (this: AppWorld, question: string) { await this.ask(question); assert.equal(this.last.status, 200, this.last.raw); });
Given('{string} has asked {string}', async function (this: AppWorld, who: string, question: string) {
  this.current = who;
  await this.ask(question);
  assert.equal(this.last.status, 200, this.last.raw);
});
When('{string} asks {string}', async function (this: AppWorld, who: string, question: string) { this.current = who; await this.ask(question); });
When('{string} asks {string} about {string}\'s {string}', async function (this: AppWorld, who: string, question: string, owner: string, name: string) {
  this.scope = [this.people.get(owner)!.documents.get(name)!];
  this.current = who;
  await this.ask(question);
});
When('I delete the conversation', async function (this: AppWorld) {
  assert.equal((await this.call('DELETE', `/conversations/${this.me.conversation}`)).status, 204);
});
async function assertNotSent(this: AppWorld, question: string, text: string) {
  await this.ask(question);
  assert.ok(!this.model.everythingSent.includes(text));
}

Then('the answer contains {string}', function (this: AppWorld, text: string) {
  assert.equal(this.answer.status, 'answered');
  assert.ok(this.answer.claims.some((c) => c.text.includes(text)), this.last.raw);
});
Then('it cites {string} with the quote {string}', function (this: AppWorld, name: string, quote: string) {
  const citation = this.answer.claims[0]?.citations[0];
  assert.equal(citation?.documentName, name);
  assert.equal(citation?.quote, quote);
});
Then('it cites page {int}', function (this: AppWorld, page: number) { assert.equal(this.answer.claims[0]?.citations[0]?.page, page, this.last.raw); });
Then('the citation has a highlight on page {int}', function (this: AppWorld, page: number) {
  assert.ok(this.answer.claims[0]?.citations[0]?.highlights.some((h) => h.page === page && h.bbox[2] > h.bbox[0] && h.bbox[3] > h.bbox[1]));
});
Then('I am told the answer was not found', assertNotFound);
Then('{string} is told the answer was not found', function (this: AppWorld, _who: string) { assertNotFound.call(this); });
function assertNotFound(this: AppWorld) {
  assert.equal(this.answer.status, 'not_found', this.last.raw);
  assert.deepEqual(this.answer.claims, []);
}
Then('I get quotes only', function (this: AppWorld) { assert.equal(this.answer.status, 'quotes_only'); });
Then('a related passage from {string} is shown', function (this: AppWorld, name: string) { assert.equal(this.answer.related[0]?.documentName, name); });
Then('{int} statement was withheld', function (this: AppWorld, count: number) { assert.equal(this.answer.withheldCount, count); });
Then('I am told {string} was left out', function (this: AppWorld, name: string) { assert.deepEqual(this.answer.excludedDocuments, [name]); });
Then('the response does not contain {string}', function (this: AppWorld, text: string) { assert.ok(!this.last.raw.includes(text), this.last.raw); });
Then('the request fails with {string}', function (this: AppWorld, code: string) { assert.equal(this.errorCode, code, this.last.raw); });

const history = async (world: AppWorld) => (await world.call<Conversation>('GET', `/conversations/${world.me.conversation}`)).body.messages;
Then('that earlier answer is marked outdated', async function (this: AppWorld) {
  const reply = (await history(this)).find((m) => m.role === 'assistant');
  assert.equal(reply?.role === 'assistant' && reply.answer.outdated, true);
});
Then('its citation still says version {int}', async function (this: AppWorld, version: number) {
  const reply = (await history(this)).find((m) => m.role === 'assistant');
  assert.equal(reply?.role === 'assistant' && reply.answer.claims[0]?.citations[0]?.version, version);
});
Then('that earlier answer says its source was deleted', async function (this: AppWorld) {
  const reply = (await history(this)).find((m) => m.role === 'assistant');
  assert.equal(reply?.role === 'assistant' && reply.answer.status, 'source_deleted');
});
Then('a follow-up question does not send {string} to the model', async function (this: AppWorld, text: string) {
  await assertNotSent.call(this, 'And how much is it now?', text);
  assert.ok(this.model.sent.some((r) => r.task === 'rewrite'));
});

// ---- isolation and storage
Then('{string} sees no documents', async function (this: AppWorld, who: string) {
  assert.deepEqual((await this.call('GET', '/documents', undefined, who)).body, []);
});
Then('{string} gets {string} for every action on {string}\'s {string}', async function (this: AppWorld, who: string, code: string, owner: string, name: string) {
  const id = this.people.get(owner)!.documents.get(name);
  const file = () => { const f = new FormData(); f.set('file', new Blob(['text']), 'x.txt'); return f; };
  for (const [method, path, body] of [['GET', 'file'], ['POST', 'versions', file()], ['POST', 'restore'], ['DELETE', '']] as const) {
    this.last = await this.call(method, `/documents/${id}/${path}`, body, who);
    assert.equal(this.errorCode, code, `${method} ${path}`);
  }
  this.current = owner;
  assert.equal((await this.document(name)).version, 1);
});
Then('{string} gets {string} for every action on {string}\'s conversation', async function (this: AppWorld, who: string, code: string, owner: string) {
  const conversationId = this.people.get(owner)!.conversation;
  for (const [method, path, body] of [['GET', `/conversations/${conversationId}`], ['DELETE', `/conversations/${conversationId}`], ['POST', '/ask', { conversationId, question: 'And?' }]] as const) {
    this.last = await this.call(method, path, body, who);
    assert.equal(this.errorCode, code, `${method} ${path}`);
  }
});
Then('a query for all chunks run as {string} returns no rows', async function (this: AppWorld, who: string) {
  const { rows } = await this.owner.query('SELECT id FROM users WHERE email = $1', [`${who}@example.com`]);
  assert.equal((await this.db.withUser(rows[0].id, (sql) => sql.query('SELECT * FROM chunks'))).rowCount, 0);
  assert.notEqual((await this.owner.query('SELECT * FROM chunks')).rowCount, 0);
});
Then('a query for all chunks run as nobody returns no rows', async function (this: AppWorld) {
  assert.equal((await this.db.pool.query('SELECT * FROM chunks')).rowCount, 0);
});
Then('{string}\'s old session is rejected', async function (this: AppWorld, who: string) {
  assert.equal((await this.call('GET', '/documents', undefined, who)).status, 401);
});
Then('nothing containing {string} is stored as document text', async function (this: AppWorld, text: string) {
  assert.deepEqual((await this.tablesContaining(text)).filter((t) => t === 'chunks' || t === 'versions'), []);
});
Then('no table contains {string}', async function (this: AppWorld, text: string) { assert.deepEqual(await this.tablesContaining(text), []); });

// ---- reliability
const claim = async (world: AppWorld) => (await world.db.pool.query<{ owner_id: string }>(`SELECT * FROM claim_next_version('10 minutes')`)).rows[0];
Given('the server crashes while processing it', async function (this: AppWorld) { assert.ok(await claim(this)); });
When('the server starts again', async function (this: AppWorld) {
  await this.stop();
  await this.start();
  this.worker.start();
  await this.worker.idle();
});
Given('processing takes a long time', function (this: AppWorld) { this.slowEmbedding = true; });
When('the server is restarted {int} times while processing', async function (this: AppWorld, times: number) {
  for (let i = 0; i < times; i++) {
    await this.embeddingStarted();
    await this.stop();
    await this.start();
    this.worker.start();
  }
  this.slowEmbedding = false;
  await this.worker.idle();
});
When('I upload a text file with {int} paragraphs', async function (this: AppWorld, count: number) {
  await this.upload('huge.txt', Array.from({ length: count }, (_, i) => `Paragraph ${i}. ${'All parties agree to the terms. '.repeat(30)}`).join('\n\n'));
});
Then('the first two files taken for processing belong to different people', async function (this: AppWorld) {
  assert.notEqual((await claim(this))?.owner_id, (await claim(this))?.owner_id);
});
Then('the document has failed with a reason mentioning {string}', async function (this: AppWorld, words: string) {
  const document = (await this.call<DocumentSummary[]>('GET', '/documents')).body[0]!;
  assert.ok(JSON.stringify(document).includes('"failed"') && JSON.stringify(document).includes(words), JSON.stringify(document));
});

Given('the model claims {string} misquoting it first and then quoting {string}', function (this: AppWorld, text: string, quote: string) {
  let attempts = 0;
  this.model.claims.push({ text, quote: () => (attempts++ === 0 ? 'the rents is about 1,200 EUR monthly' : quote) });
});
Then('the model was asked to answer {int} times', function (this: AppWorld, times: number) {
  assert.equal(this.model.sent.filter((r) => r.task === 'answer').length, times);
});

When('I upload a text file with {int} paragraphs of different lengths', async function (this: AppWorld, count: number) {
  await this.upload('mixed.txt', Array.from({ length: count }, (_, i) => `Paragraph ${i}. ${`word${i} `.repeat(20 + ((i * 37) % 160))}`).join('\n\n'));
});
Then('every stored passage has the vector of its own text', async function (this: AppWorld) {
  const { rows } = await this.owner.query<{ content: string; heading: string | null; embedding: string }>('SELECT content, heading, embedding FROM chunks');
  assert.ok(rows.length > 32, `only ${rows.length} passages`);
  const expected = await embedWords(rows.map((r) => (r.heading ? `${r.heading}\n${r.content}` : r.content)));
  for (const [i, row] of rows.entries()) {
    const stored = JSON.parse(row.embedding) as number[];
    assert.ok(stored.every((x, d) => Math.abs(x - expected[i]![d]!) < 1e-5), `passage ${i} has another passage's vector`);
  }
});
