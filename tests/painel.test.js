// Testa a lógica do Code.gs no Node, simulando os serviços do Google.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

function carregar() {
  const cache = new Map(), props = new Map();
  const ctx = {
    console: { log() {}, error() {} },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256' },
      computeDigest: (alg, txt) => Array.from(crypto.createHash(alg).update(txt, 'utf8').digest()).map(b => (b > 127 ? b - 256 : b)),
      getUuid: () => crypto.randomUUID(),
      formatDate: (d) => d.toISOString().slice(0, 10).split('-').reverse().join('/'),
      sleep() {},
    },
    CacheService: { getScriptCache: () => ({ get: k => cache.has(k) ? cache.get(k) : null, put: (k, v) => cache.set(k, String(v)), remove: k => cache.delete(k) }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props.has(k) ? props.get(k) : null, setProperty: (k, v) => props.set(k, v) }) },
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../apps-script/Code.gs'), 'utf8'), ctx);
  return { ctx, cache, props };
}

function comUsuario(senha, temporaria) {
  const amb = carregar();
  amb.ctx.salvarUsuarios_({ coordenacao: amb.ctx.criarRegistro_(senha, temporaria) });
  return amb;
}

test('a senha nunca é guardada em texto, só o hash com sal', () => {
  const { props } = comUsuario('Segredo123', false);
  const guardado = props.get('USUARIOS');
  assert.ok(!guardado.includes('Segredo123'));
  const reg = JSON.parse(guardado).coordenacao;
  assert.match(reg.hash, /^[0-9a-f]{64}$/);
  assert.ok(reg.salt);
});

test('login certo cria sessão; login errado é recusado', () => {
  const { ctx } = comUsuario('Segredo123', false);
  const r = ctx.entrar('  Coordenacao ', 'Segredo123');
  assert.equal(r.login, 'coordenacao');
  assert.equal(r.trocar, false);
  assert.equal(ctx.validarSessao_(r.token), 'coordenacao');
  assert.throws(() => ctx.entrar('coordenacao', 'errada1'), /incorretos/);
});

test('bloqueia o login depois de 5 erros seguidos', () => {
  const { ctx } = comUsuario('Segredo123', false);
  for (let i = 0; i < 5; i++) assert.throws(() => ctx.entrar('coordenacao', 'x'), /incorretos/);
  assert.throws(() => ctx.entrar('coordenacao', 'Segredo123'), /Muitas tentativas/);
});

test('com senha provisória, nenhum dado é entregue até trocar', () => {
  const { ctx } = comUsuario('Provisoria1', true);
  const r = ctx.entrar('coordenacao', 'Provisoria1');
  assert.equal(r.trocar, true);
  assert.throws(() => ctx.validarSessao_(r.token), /Troca de senha pendente/);
  assert.throws(() => ctx.trocarSenha(r.token, 'Provisoria1', 'curta'), /8 caracteres/);
  assert.throws(() => ctx.trocarSenha(r.token, 'Provisoria1', 'somenteletras'), /letras e números/);
  ctx.trocarSenha(r.token, 'Provisoria1', 'NovaSenha2026');
  assert.equal(ctx.validarSessao_(r.token), 'coordenacao');
});

test('sair encerra a sessão', () => {
  const { ctx } = comUsuario('Segredo123', false);
  const r = ctx.entrar('coordenacao', 'Segredo123');
  ctx.sair(r.token);
  assert.throws(() => ctx.validarSessao_(r.token), /Sessão expirada/);
});

test('marca como atrasado só depois do prazo da fase', () => {
  const { ctx } = carregar();
  const agora = new Date('2026-10-22T12:00:00Z');
  const fase = { id: '100001', rotulo: 'Em pré-análise', limite: 5 };
  const card = (dias) => ({
    id: '1', title: 'Aluna Fictícia', createdAt: '2026-09-01T12:00:00Z', fields: [],
    phases_history: [{ phase: { id: '100001' }, lastTimeIn: new Date(agora - dias * 86400000).toISOString() }],
  });
  assert.equal(ctx.paraCard(card(5), fase, agora).atrasado, false);
  const c = ctx.paraCard(card(6), fase, agora);
  assert.equal(c.atrasado, true);
  assert.equal(c.diasNaFase, 6);
  assert.equal(c.parecer, true); // pré-análise é a etapa de parecer
});

test('identifica quem pediu o ajuste', () => {
  const { ctx } = carregar();
  const f = (id, value, name) => ({ field: { id }, value, name: name || id });
  const igual = ctx.ajustesDoCard_([f('ajuste_solicitado', 'Revisar ABNT'), f('ajuste_solicitado_pela_equipe', 'Revisar ABNT')], 0);
  assert.match(igual[0].rotulo, /pela equipe/);
  const orient = ctx.ajustesDoCard_([f('ajuste_solicitado', 'Trocar título')], 0);
  assert.match(orient[0].rotulo, /pelo orientador/);
  const cortado = ctx.ajustesDoCard_([f('ajuste_solicitado', 'x'.repeat(600))], 500);
  assert.ok(cortado[0].texto.length <= 501);
});

test('nome do orientador vem do texto legível, nunca do id da conexão', () => {
  const { ctx } = carregar();
  assert.equal(ctx.nomeOrientador([{ field: { id: 'professores_programa' }, report_value: 'Profa. Dra. Lívia Montenegro' }]), 'Profa. Dra. Lívia Montenegro');
  assert.equal(ctx.nomeOrientador([{ field: { id: 'professores_programa' }, report_value: '["12345"]' }]), '—');
});
