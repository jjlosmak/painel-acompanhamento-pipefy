// ====================================================================
// PAINEL DA COORDENAÇÃO — EduCAPES (SOMENTE LEITURA)
// Projeto NOVO do Apps Script: "EduCAPES - Painel da coordenação"
// (não cole este código nos projetos "Busca de alunos" nem "Webhook Planilha")
// Versão 1.0 (21/10/2026)
//
// O que faz: lê os cards do pipe FORMULARIO EDUCAPES e mostra, numa página
// web organizada por abas (pré-análise, com o orientador, ajuste, cadastro,
// aprovados...), produto, aluno(a), orientador, data de envio e há quantos
// dias o card está na fase. Não move nem altera nenhum card.
// Nunca mostra CPF nem e-mail do aluno.
//
// Requisitos (Configurações do projeto → Propriedades do script):
//   PIPEFY_TOKEN  = o mesmo token usado nos outros dois scripts
// Acesso: tela de login. Usuários ficam na propriedade USUARIOS (só o hash da
// senha, nunca a senha). Criar/redefinir/remover usuários pelas funções
// criarUsuario / redefinirSenha / removerUsuario / listarUsuarios (no editor).
// Versão 2.0 (21/10/2026): login e senha no lugar da senha no link.
// ====================================================================

const PIPE_ID = "100000";            // ← id do seu pipe (os ids abaixo são de exemplo)
const API_URL = "https://api.pipefy.com/graphql";
const FUSO = "America/Fortaleza";
const EMAIL_ALERTA = "seu-email@exemplo.com";
const CACHE_CHAVE = "painel_dados_v3";
const CACHE_SEGUNDOS = 3600;          // guarda por 1 h (o gatilho horário renova)
const ATUALIZAR_MIN_SEGUNDOS = 120;   // botão "Atualizar" só relê se passou disso

const CAMPO_TITULO = "t_tulo_do_produto";
const CAMPO_ORIENTADOR = "professores_programa";
const CAMPO_LINK_EDUCAPES = "link_para_educapes";

// Abas do painel → fases do Pipefy. "limite" = dias para marcar como atrasado.
const ABAS = [
  { id: "preanalise",  nome: "Pré-análise (NIT)",         fases: [{ id: "100001", rotulo: "Em pré-análise", limite: 5 }] },
  { id: "orientador",  nome: "Com o orientador",          fases: [{ id: "100002", rotulo: "Avaliação do orientador", limite: 7 },
                                                                   { id: "100003", rotulo: "Reavaliação do ajuste", limite: 7 }] },
  { id: "ajuste",      nome: "Aguardando ajuste do aluno", fases: [{ id: "100004", rotulo: "Aguardando ajuste", limite: 0 }] },
  { id: "cadastro",    nome: "Em cadastro no EduCAPES",    fases: [{ id: "100005", rotulo: "Em cadastro", limite: 0 }] },
  { id: "aprovados",   nome: "Aprovados",                  fases: [{ id: "100006", rotulo: "Aprovado", limite: 0 }] },
  { id: "rejeitados",  nome: "Rejeitados",                 fases: [{ id: "100007", rotulo: "Rejeitado", limite: 0 }] },
  { id: "arquivados",  nome: "Arquivados",                 fases: [{ id: "100008", rotulo: "Arquivado", limite: 0 }] },
  { id: "atencao",     nome: "Precisa de atenção",         fases: [{ id: "100009", rotulo: "Formulário precisa de atenção", limite: 0 }] }
];

// ---------------------------------------------------------------- página
// A página abre para qualquer pessoa, mas só mostra o formulário de login.
// Nenhum dado sai do servidor sem uma sessão válida.
function doGet() {
  return HtmlService.createHtmlOutputFromFile("Index")
    .setTitle("Acompanhamento de produtos — Mestrado")
    .addMetaTag("viewport", "width=device-width, initial-scale=1")
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

// ---------------------------------------------------------------- login e segurança
const SESSAO_SEGUNDOS = 21600;      // 6 h (máximo do cache do Apps Script)
const MAX_TENTATIVAS = 5;           // erros seguidos antes de bloquear o login
const BLOQUEIO_SEGUNDOS = 900;      // bloqueio de 15 min
const SENHA_MIN = 8;
const RODADAS_HASH = 1000;

function lerUsuarios_() {
  return JSON.parse(PropertiesService.getScriptProperties().getProperty("USUARIOS") || "{}");
}
function salvarUsuarios_(u) {
  PropertiesService.getScriptProperties().setProperty("USUARIOS", JSON.stringify(u));
}
function normalizarLogin_(l) { return String(l || "").trim().toLowerCase().slice(0, 60); }

function hashSenha_(senha, salt) {
  let h = salt + ":" + String(senha);
  for (let i = 0; i < RODADAS_HASH; i++) {
    h = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h)
      .map(function (b) { return ("0" + (b & 0xff).toString(16)).slice(-2); }).join("");
  }
  return h;
}
function criarRegistro_(senha, temporaria) {
  const salt = Utilities.getUuid();
  return { salt: salt, hash: hashSenha_(senha, salt), temp: !!temporaria, criadoEm: new Date().toISOString() };
}
function senhaConfere_(reg, senha) { return !!reg && hashSenha_(senha, reg.salt) === reg.hash; }

// Chamada pela tela de login.
function entrar(login, senha) {
  const l = normalizarLogin_(login);
  const cache = CacheService.getScriptCache();
  const chaveTent = "tent_" + l;
  if (Number(cache.get(chaveTent) || 0) >= MAX_TENTATIVAS) {
    throw new Error("Muitas tentativas. Aguarde 15 minutos e tente de novo.");
  }
  const reg = lerUsuarios_()[l];
  if (!l || !senhaConfere_(reg, senha)) {
    cache.put(chaveTent, String(Number(cache.get(chaveTent) || 0) + 1), BLOQUEIO_SEGUNDOS);
    throw new Error("Login ou senha incorretos.");
  }
  cache.remove(chaveTent);
  const token = Utilities.getUuid() + Utilities.getUuid();
  cache.put("sess_" + token, l, SESSAO_SEGUNDOS);
  return { token: token, login: l, trocar: !!reg.temp };
}

function sair(token) {
  CacheService.getScriptCache().remove("sess_" + String(token));
  return true;
}

// Devolve o login da sessão ou lança "Sessão expirada" (não exige senha definitiva).
function sessaoLogin_(token) {
  const l = CacheService.getScriptCache().get("sess_" + String(token || ""));
  if (!l || !lerUsuarios_()[l]) throw new Error("Sessão expirada. Entre novamente.");
  return l;
}

// Sessão válida E senha já trocada. Com senha provisória, nenhum dado é entregue.
function validarSessao_(token) {
  const l = sessaoLogin_(token);
  if (lerUsuarios_()[l].temp) throw new Error("Troca de senha pendente.");
  return l;
}

// O próprio usuário troca a senha (precisa da senha atual).
function trocarSenha(token, atual, nova) {
  const l = sessaoLogin_(token);
  const cache = CacheService.getScriptCache();
  const chaveTent = "tent_" + l;
  if (Number(cache.get(chaveTent) || 0) >= MAX_TENTATIVAS) throw new Error("Muitas tentativas. Aguarde 15 minutos.");
  const usuarios = lerUsuarios_();
  if (!senhaConfere_(usuarios[l], atual)) {
    cache.put(chaveTent, String(Number(cache.get(chaveTent) || 0) + 1), BLOQUEIO_SEGUNDOS);
    throw new Error("A senha atual está incorreta.");
  }
  nova = String(nova || "");
  if (nova.length < SENHA_MIN) throw new Error("A nova senha precisa ter pelo menos " + SENHA_MIN + " caracteres.");
  if (nova === String(atual)) throw new Error("A nova senha precisa ser diferente da atual.");
  if (!/[A-Za-z]/.test(nova) || !/\d/.test(nova)) throw new Error("Use letras e números na nova senha.");
  usuarios[l] = criarRegistro_(nova, false);
  salvarUsuarios_(usuarios);
  cache.remove(chaveTent);
  return true;
}

// ---- Administração (rode no editor; edite as duas linhas antes de executar) ----
// Depois de executar, APAGUE a senha temporária do código.
const NOVO_LOGIN = "";            // ex.: "coordenacao"
const SENHA_TEMPORARIA = "";      // ex.: uma senha provisória; a pessoa troca no 1º acesso

function criarUsuario() {
  const l = normalizarLogin_(NOVO_LOGIN);
  if (!l || String(SENHA_TEMPORARIA).length < SENHA_MIN) throw new Error("Preencha NOVO_LOGIN e SENHA_TEMPORARIA (mín. " + SENHA_MIN + " caracteres).");
  const u = lerUsuarios_();
  if (u[l]) throw new Error("O login '" + l + "' já existe. Use redefinirSenha.");
  u[l] = criarRegistro_(SENHA_TEMPORARIA, true);
  salvarUsuarios_(u);
  console.log("Usuário criado: " + l + ". Ele deverá trocar a senha no primeiro acesso. Agora apague a senha temporária do código.");
}
function redefinirSenha() {
  const l = normalizarLogin_(NOVO_LOGIN);
  const u = lerUsuarios_();
  if (!u[l]) throw new Error("O login '" + l + "' não existe.");
  if (String(SENHA_TEMPORARIA).length < SENHA_MIN) throw new Error("SENHA_TEMPORARIA precisa ter pelo menos " + SENHA_MIN + " caracteres.");
  u[l] = criarRegistro_(SENHA_TEMPORARIA, true);
  salvarUsuarios_(u);
  CacheService.getScriptCache().remove("tent_" + l);
  console.log("Senha de '" + l + "' redefinida (será trocada no próximo acesso). Apague a senha temporária do código.");
}
function removerUsuario() {
  const l = normalizarLogin_(NOVO_LOGIN);
  const u = lerUsuarios_();
  if (!u[l]) throw new Error("O login '" + l + "' não existe.");
  delete u[l];
  salvarUsuarios_(u);
  console.log("Usuário removido: " + l);
}
function listarUsuarios() {
  const u = lerUsuarios_();
  const nomes = Object.keys(u);
  console.log(nomes.length ? nomes.map(function (n) { return n + (u[n].temp ? " (senha temporária)" : ""); }).join("\n") : "Nenhum usuário.");
}

// Chamada pela página (google.script.run). Exige sessão válida.
function obterDados(token, forcar) {
  validarSessao_(token);

  const cache = CacheService.getScriptCache();
  const guardado = cache.get(CACHE_CHAVE);
  if (guardado) {
    const d = JSON.parse(guardado);
    const idade = (Date.now() - d.geradoEmMs) / 1000;
    if (!forcar || idade < ATUALIZAR_MIN_SEGUNDOS) return d;
  }
  return montarDados();
}

// Rode UMA vez no editor: renova os dados todo dia útil a cada hora.
function instalarAtualizacaoHoraria() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === "atualizarCache") ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger("atualizarCache").timeBased().everyHours(1).create();
  atualizarCache();
}

function atualizarCache() {
  try { montarDados(); }
  catch (e) { console.error("Painel: " + e); alertar("Painel da coordenação: falha ao ler o Pipefy", String(e)); }
}

// ---------------------------------------------------------------- leitura
function montarDados() {
  const agora = new Date();
  const abas = ABAS.map(function (aba) {
    const cards = [];
    aba.fases.forEach(function (fase) {
      lerCardsDaFase(fase.id).forEach(function (c) { cards.push(paraCard(c, fase, agora)); });
    });
    // mais tempo parado primeiro
    cards.sort(function (a, b) { return b.diasNaFase - a.diasNaFase; });
    return { id: aba.id, nome: aba.nome, total: cards.length,
             atrasados: cards.filter(function (c) { return c.atrasado; }).length, cards: cards };
  });
  const dados = {
    geradoEmMs: agora.getTime(),
    geradoEm: Utilities.formatDate(agora, FUSO, "dd/MM/yyyy HH:mm"),
    abas: abas
  };
  const txt = JSON.stringify(dados);
  if (txt.length < 95000) CacheService.getScriptCache().put(CACHE_CHAVE, txt, CACHE_SEGUNDOS);
  return dados;
}

function lerCardsDaFase(faseId) {
  const q = 'query($id: ID!, $after: String) { phase(id: $id) { cards(first: 50, after: $after) {' +
    ' pageInfo { hasNextPage endCursor }' +
    ' edges { node { id title createdAt fields { field { id } value report_value }' +
    ' phases_history { phase { id } lastTimeIn } } } } } }';
  let after = null, todos = [], guarda = 0;
  do {
    const d = pipefy(q, { id: faseId, after: after });
    const conn = d.phase.cards;
    conn.edges.forEach(function (e) { todos.push(e.node); });
    after = conn.pageInfo.hasNextPage ? conn.pageInfo.endCursor : null;
  } while (after && ++guarda < 10);
  return todos;
}

function paraCard(c, fase, agora) {
  const h = (c.phases_history || []).filter(function (p) { return String(p.phase.id) === fase.id; })[0];
  const entrada = h && h.lastTimeIn ? new Date(h.lastTimeIn) : new Date(c.createdAt);
  const dias = Math.max(0, Math.floor((agora - entrada) / 86400000));
  return {
    id: String(c.id),
    aluno: String(c.title || "").trim(),
    produto: textoCampo(c.fields, CAMPO_TITULO) || "(sem título)",
    orientador: nomeOrientador(c.fields),
    enviadoEm: Utilities.formatDate(new Date(c.createdAt), FUSO, "dd/MM/yyyy"),
    naFaseDesde: Utilities.formatDate(entrada, FUSO, "dd/MM/yyyy"),
    diasNaFase: dias,
    fase: fase.rotulo,
    atrasado: fase.limite > 0 && dias > fase.limite,
    parecer: FASES_PARECER.indexOf(fase.id) > -1,
    ajustes: fase.id === FASE_AJUSTE ? ajustesDoCard_(c.fields, 500) : [],
    linkEduCapes: fase.id === "100006" ? (textoCampo(c.fields, CAMPO_LINK_EDUCAPES) || "") : ""
  };
}

// O que foi pedido para o aluno ajustar (só faz sentido na fase "Aguardando ajuste").
const FASE_AJUSTE = "100004";
function ajustesDoCard_(fields, limite) {
  const cortar = function (t) { t = String(t || "").trim(); return limite && t.length > limite ? t.slice(0, limite).trim() + "…" : t; };
  const pedido = textoCampo(fields, "ajuste_solicitado");
  const equipe = textoCampo(fields, "ajuste_solicitado_pela_equipe");
  const falta = (fields || []).filter(function (f) { return /AINDA FALTA AJUSTAR/i.test(f.name || ""); })[0];
  const faltaTxt = falta && falta.value ? String(falta.value).trim() : "";
  const out = [];
  if (pedido) {
    out.push({ rotulo: (equipe && equipe === pedido) ? "Ajuste pedido pela equipe (NIT/coordenação)" : "Ajuste pedido pelo orientador", texto: cortar(pedido) });
  } else if (equipe) {
    out.push({ rotulo: "Ajuste pedido pela equipe (NIT/coordenação)", texto: cortar(equipe) });
  }
  if (faltaTxt) out.push({ rotulo: "Ainda falta ajustar", texto: cortar(faltaTxt) });
  return out;
}

function campo(fields, id) {
  return (fields || []).filter(function (f) { return f.field && f.field.id === id; })[0];
}
function textoCampo(fields, id) {
  const f = campo(fields, id);
  return f && f.value ? String(f.value).trim() : "";
}
function nomeOrientador(fields) {
  const f = campo(fields, CAMPO_ORIENTADOR);
  if (!f) return "—";
  const txt = String(f.report_value || "").trim();
  if (txt && !/^[\[\]"\d,\s]+$/.test(txt)) return txt;
  return "—";
}

// ---------------------------------------------------------------- detalhe do card
// Etapas em que a coordenação dá o parecer (só a pré-análise; as do orientador ficam de fora).
const FASES_PARECER = ["100001"];
const CAMPOS_OCULTOS = ["cpf", "email_para_contanto"];   // LGPD: nunca aparecem no painel

// Ids dos campos do formulário inicial (o que a aluna preenche). Guardado em cache.
function idsFormularioInicial() {
  const cache = CacheService.getScriptCache();
  const g = cache.get("painel_form_ini");
  if (g) return JSON.parse(g);
  const d = pipefy('query($id: ID!) { pipe(id: $id) { start_form_fields { id } } }', { id: PIPE_ID });
  const ids = d.pipe.start_form_fields.map(function (f) { return f.id; });
  cache.put("painel_form_ini", JSON.stringify(ids), 21600);
  return ids;
}

function lerCardDoPipe(cardId) {
  if (!/^\d+$/.test(String(cardId))) throw new Error("Card inválido.");
  const d = pipefy('query($id: ID!) { card(id: $id) { pipe { id } current_phase { id }' +
    ' fields { name value report_value field { id type } } } }', { id: String(cardId) });
  if (!d.card || String(d.card.pipe.id) !== PIPE_ID) throw new Error("Card não pertence ao pipe.");
  return d.card;
}

// Chamada pela página ao clicar num cartão: devolve o formulário preenchido.
function obterDetalhe(k, cardId) {
  validarSessao_(k);
  const card = lerCardDoPipe(cardId);
  const itens = [];
  const doForm = idsFormularioInicial();
  card.fields.forEach(function (f) {
    if (!f.field || doForm.indexOf(f.field.id) === -1) return;
    if (CAMPOS_OCULTOS.indexOf(f.field.id) > -1 || /^COD_VALIDA/i.test(f.name || "")) return;
    const item = { rotulo: String(f.name || "").replace(/^\*\s*/, ""), texto: "", arquivos: [] };
    const bruto = f.value == null ? "" : String(f.value).trim();
    if (!bruto || bruto === "[]") return;
    if (f.field.type === "attachment") {
      try {
        JSON.parse(bruto).forEach(function (u) {
          if (/^https?:\/\//.test(u)) {
            const nome = decodeURIComponent(String(u).split("?")[0].split("/").pop() || "arquivo");
            item.arquivos.push({ nome: nome, url: u });
          }
        });
      } catch (e) { return; }
      if (!item.arquivos.length) return;
    } else {
      let t = String(f.report_value || "").trim();
      if (!t || /^[\[\]"\d,\s]+$/.test(t)) t = bruto;
      const m = t.match(/^(\d{4})-(\d{2})-(\d{2})(T.*)?$/);
      item.texto = m ? m[3] + "/" + m[2] + "/" + m[1] : t.replace(/^\["?|"?\]$/g, "");
    }
    itens.push(item);
  });
  return {
    id: String(cardId), campos: itens,
    parecer: FASES_PARECER.indexOf(String(card.current_phase.id)) > -1,
    ajustes: String(card.current_phase.id) === FASE_AJUSTE ? ajustesDoCard_(card.fields, 0) : []
  };
}

// Chamada pela página ao abrir um cartão que está em etapa de parecer.
// Gera (ou reaproveita) o link público do formulário da fase atual do card.
// Só habilita o link público da fase; não altera dados nem move o card.
function obterLinkParecer(k, cardId) {
  validarSessao_(k);
  const card = lerCardDoPipe(cardId);
  if (FASES_PARECER.indexOf(String(card.current_phase.id)) === -1) return { url: "" };
  const d = pipefy('mutation { configurePublicPhaseFormLink(input: { cardId: "' + String(cardId) +
    '", enable: true }) { url } }', {});
  return { url: (d.configurePublicPhaseFormLink && d.configurePublicPhaseFormLink.url) || "" };
}

// ---------------------------------------------------------------- Pipefy
function pipefy(query, variables) {
  const token = PropertiesService.getScriptProperties().getProperty("PIPEFY_TOKEN");
  if (!token) throw new Error("PIPEFY_TOKEN não cadastrado nas propriedades do script.");
  const esperas = [2000, 5000, 10000];
  for (let t = 0; ; t++) {
    let r;
    try {
      r = UrlFetchApp.fetch(API_URL, {
        method: "post", contentType: "application/json", muteHttpExceptions: true,
        headers: { Authorization: "Bearer " + token },
        payload: JSON.stringify({ query: query, variables: variables || {} })
      });
    } catch (e) {
      if (t < esperas.length) { Utilities.sleep(esperas[t]); continue; }
      throw e;
    }
    const code = r.getResponseCode();
    if ([429, 500, 502, 503, 504].indexOf(code) > -1 && t < esperas.length) { Utilities.sleep(esperas[t]); continue; }
    const j = JSON.parse(r.getContentText());
    if (code !== 200 || j.errors) throw new Error("Pipefy: " + (j.errors ? JSON.stringify(j.errors).slice(0, 400) : code));
    return j.data;
  }
}

function alertar(assunto, corpo) {
  try {
    const p = PropertiesService.getScriptProperties();
    const ultimo = Number(p.getProperty("ULTIMO_ALERTA") || 0);
    if (Date.now() - ultimo < 3600000) return;
    p.setProperty("ULTIMO_ALERTA", String(Date.now()));
    MailApp.sendEmail({ to: EMAIL_ALERTA, subject: "[ALERTA EduCAPES] " + assunto, body: corpo });
  } catch (e) { console.error(e); }
}

// Teste no editor: lê o pipe e mostra as contagens (não grava nada).
function testarPainel() {
  const d = montarDados();
  d.abas.forEach(function (a) { console.log(a.nome + ": " + a.total + " (atrasados: " + a.atrasados + ")"); });
  console.log("Gerado em " + d.geradoEm);
}
