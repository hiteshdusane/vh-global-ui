import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import axios from 'axios';
import ts from 'typescript';

function loadClient(path) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8').replaceAll('import.meta.env', '__env');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const exports = {};
  runInNewContext(outputText, { exports, __env: { VITE_API_URL: 'https://api.example.test' }, require: () => axios });
  return exports.default;
}

for (const path of ['../src/services/api.ts', '../src/api/client.ts']) {
  test(`${path}: bodyless GET avoids JSON preflight header; JSON writes retain content type and payload`, async () => {
    const client = loadClient(path);
    const sent = [];
    client.defaults.adapter = async config => {
      sent.push(config);
      return { data: {}, status: 200, statusText: 'OK', headers: {}, config };
    };
    await client.get('/catalogue');
    assert.equal(sent[0].headers.get('Content-Type'), undefined);
    for (const method of ['post', 'put']) {
      await client[method]('/catalogue', { name: 'Coir' });
      const request = sent.at(-1);
      assert.equal(request.headers.get('Content-Type'), 'application/json');
      assert.deepEqual(JSON.parse(request.data), { name: 'Coir' });
      assert.equal(request.baseURL, 'https://api.example.test');
    }
  });
}
