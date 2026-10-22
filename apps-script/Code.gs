// ====================================================================
// PAINEL DA COORDENAÇÃO — EduCAPES
// Projeto do Apps Script: "EduCAPES - Painel da coordenação"
// (não cole este código nos projetos "Busca de alunos" nem "Webhook Planilha")
//
// O que faz: lê os cards do pipe FORMULARIO EDUCAPES e mostra, numa página
// web organizada por abas, produto, aluno(a), orientador, data de envio e há
// quantos dias o card está na fase. Nunca mostra CPF nem e-mail do aluno.
//
// v1.0 (21/10/2026) leitura · v2.0 login e senha · v2.1 destaque do ajuste
// v3.0 (21/10/2026): PARECER PELO PAINEL. Na pré-análise, a pessoa logada
//   responde o mesmo formulário da fase (Sim / Não / Ajustar + textos) dentro
//   do painel; o script grava os campos no card (o Pipefy segue com as
//   automações de sempre) e registra QUEM deu o parecer num LOG (planilha
//   privada do administrador). Aba "Log" só para administradores (ADMINS).
//   O link público da fase foi DESATIVADO no painel (não dá para saber quem usa).
// v3.0.1 (21/10/2026): o parecer mostra só a decisão e o comentário/justificativa/ajuste
//   (CPF, semestre, coautoria e demais dados do aluno saem do formulário de parecer).
// v3.1 (21/10/2026): aba "Acessos" na planilha do log (só o administrador vê): logins certos e
//   errados, bloqueios, saídas, trocas de senha, pareceres recusados, com IP informado
//   pelo navegador, ID do aparelho e navegador/sistema. O painel continua mostrando só
//   os pareceres. Nunca grava senha.
// v3.2 (21/10/2026): aba "Pré-análise (Coordenação)"; botão grande "Abrir no EduCAPES" na
//   janela dos aprovados (link achado também por URL do EduCAPES em qualquer campo);
//   aba "Precisa de atenção" desativada (comentada em ABAS).
// v3.2.1 (21/10/2026): busca também pelo ID do card (aceita "#"); ID aparece no cartão e na janela.
// v3.3 (21/10/2026): dados para filtros/ordenação/calendário (enviadoIso) e "voltou do ajuste":
//   na pré-análise, card que passou por Aguardando ajuste traz o que foi pedido e o que o
//   aluno respondeu (descrição, link e arquivo corrigidos). Só leitura. Cache painel_dados_v5.
// v3.4 (21/10/2026): atraso em dois níveis ("Atrasado" após o prazo; "Muito atrasado" após
//   o limite crítico de cada fase) e linha do tempo do card na janela de detalhe
//   (consulta separada; se falhar, a janela abre normalmente sem ela). Cache painel_dados_v6.
//
// Propriedades do script:
//   PIPEFY_TOKEN     = token do Pipefy (o mesmo dos outros scripts)
//   USUARIOS         = criada pelas funções de administração
//   PARECER_MODO     = "real" para gravar no Pipefy. Sem ela = MODO TESTE
//                      (só grava no log, nada vai ao Pipefy).
//   LOG_PLANILHA_ID  = criada sozinha por prepararLog()
// ====================================================================

const PIPE_ID = "100000";            // ← id do seu pipe (os ids abaixo são de exemplo)
const API_URL = "https://api.pipefy.com/graphql";
const FUSO = "America/Fortaleza";
const EMAIL_ALERTA = "seu-email@exemplo.com";
const CACHE_CHAVE = "painel_dados_v6";   // v3.4: atraso em dois níveis (critico)
const CACHE_SEGUNDOS = 3600;          // guarda por 1 h (o gatilho horário renova)
const ATUALIZAR_MIN_SEGUNDOS = 120;   // botão "Atualizar" só relê se passou disso

const CAMPO_TITULO = "t_tulo_do_produto";
const CAMPO_ORIENTADOR = "professores_programa";
const CAMPO_LINK_EDUCAPES = "link_para_educapes";

// Abas do painel → fases do Pipefy. "limite" = dias para marcar "Atrasado" (âmbar);
// "critico" = dias para marcar "Muito atrasado" (vermelho). Ajuste aqui se a coordenação pedir.
const ABAS = [
  { id: "preanalise",  nome: "Pré-análise (Coordenação)", fases: [{ id: "100001", rotulo: "Em pré-análise", limite: 5, critico: 15 }] },
  { id: "orientador",  nome: "Com o orientador",          fases: [{ id: "100002", rotulo: "Avaliação do orientador", limite: 7, critico: 21 },
                                                                   { id: "100003", rotulo: "Reavaliação do ajuste", limite: 7, critico: 21 }] },
  { id: "ajuste",      nome: "Aguardando ajuste do aluno", fases: [{ id: "100004", rotulo: "Aguardando ajuste", limite: 0 }] },
  { id: "cadastro",    nome: "Em cadastro no EduCAPES",    fases: [{ id: "100005", rotulo: "Em cadastro", limite: 0 }] },
  { id: "aprovados",   nome: "Aprovados",                  fases: [{ id: "100006", rotulo: "Aprovado", limite: 0 }] },
  { id: "rejeitados",  nome: "Rejeitados",                 fases: [{ id: "100007", rotulo: "Rejeitado", limite: 0 }] },
  { id: "arquivados",  nome: "Arquivados",                 fases: [{ id: "100008", rotulo: "Arquivado", limite: 0 }] },
  // DESATIVADA na v3.2 (a pedido): a coordenação não precisa ver esta fase. Para voltar, descomente.
  // { id: "atencao",     nome: "Precisa de atenção",         fases: [{ id: "100009", rotulo: "Formulário precisa de atenção", limite: 0 }] }
];

// ---------------------------------------------------------------- página
function doGet() {
  return HtmlService.createHtmlOutputFromFile("Index")
    .setTitle("Acompanhamento de produtos — Mestrado")
    .addMetaTag("viewport", "width=device-width, initial-scale=1")
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

// ---------------------------------------------------------------- login e segurança
const SESSAO_SEGUNDOS = 21600;      // 6 h (máximo do cache do Apps Script)
const MAX_TENTATIVAS = 5;
const BLOQUEIO_SEGUNDOS = 900;      // 15 min
const SENHA_MIN = 8;
const RODADAS_HASH = 1000;

// Logins que veem a aba "Log". AJUSTE para o seu login de verdade.
const ADMINS = ["admin"];
function ehAdmin_(login) { return ADMINS.indexOf(normalizarLogin_(login)) > -1; }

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

function entrar(login, senha, ctx) {
  const l = normalizarLogin_(login);
  const cache = CacheService.getScriptCache();
  const chaveTent = "tent_" + l;
  if (Number(cache.get(chaveTent) || 0) >= MAX_TENTATIVAS) {
    registrarAcesso_(l, "LOGIN BLOQUEADO", "Tentou entrar durante o bloqueio de 15 min", ctx);
    throw new Error("Muitas tentativas. Aguarde 15 minutos e tente de novo.");
  }
  const reg = lerUsuarios_()[l];
  if (!l || !senhaConfere_(reg, senha)) {
    const n = Number(cache.get(chaveTent) || 0) + 1;
    cache.put(chaveTent, String(n), BLOQUEIO_SEGUNDOS);
    // A tela continua genérica; só a planilha diz o motivo. A senha nunca é gravada.
    registrarAcesso_(l, "LOGIN FALHOU", (!l ? "Login em branco" : !reg ? "Login não existe" : "Senha incorreta") +
      " · tentativa " + n + " de " + MAX_TENTATIVAS + (n >= MAX_TENTATIVAS ? " → BLOQUEADO por 15 min" : ""), ctx);
    throw new Error("Login ou senha incorretos.");
  }
  cache.remove(chaveTent);
  const token = Utilities.getUuid() + Utilities.getUuid();
  cache.put("sess_" + token, l, SESSAO_SEGUNDOS);
  cache.put("sessctx_" + token, JSON.stringify(limparCtx_(ctx)), SESSAO_SEGUNDOS);
  registrarAcesso_(l, "LOGIN OK", reg.temp ? "Senha provisória (troca obrigatória)" : "", ctx);
  return { token: token, login: l, trocar: !!reg.temp, admin: ehAdmin_(l) };
}

function sair(token, ctx) {
  const cache = CacheService.getScriptCache();
  const l = cache.get("sess_" + String(token));
  cache.remove("sess_" + String(token));
  cache.remove("sessctx_" + String(token));
  if (l) registrarAcesso_(l, "SAIU", "", ctx);
  return true;
}

function sessaoLogin_(token) {
  const l = CacheService.getScriptCache().get("sess_" + String(token || ""));
  if (!l || !lerUsuarios_()[l]) throw new Error("Sessão expirada. Entre novamente.");
  return l;
}

function validarSessao_(token) {
  const l = sessaoLogin_(token);
  if (lerUsuarios_()[l].temp) throw new Error("Troca de senha pendente.");
  return l;
}

function trocarSenha(token, atual, nova, ctx) {
  const l = sessaoLogin_(token);
  const cache = CacheService.getScriptCache();
  const chaveTent = "tent_" + l;
  const falha = function (msg) { registrarAcesso_(l, "TROCA DE SENHA FALHOU", msg, ctx); throw new Error(msg); };
  if (Number(cache.get(chaveTent) || 0) >= MAX_TENTATIVAS) falha("Muitas tentativas. Aguarde 15 minutos.");
  const usuarios = lerUsuarios_();
  if (!senhaConfere_(usuarios[l], atual)) {
    const n = Number(cache.get(chaveTent) || 0) + 1;
    cache.put(chaveTent, String(n), BLOQUEIO_SEGUNDOS);
    registrarAcesso_(l, "TROCA DE SENHA FALHOU", "Senha atual incorreta · tentativa " + n + " de " + MAX_TENTATIVAS +
      (n >= MAX_TENTATIVAS ? " → BLOQUEADO por 15 min" : ""), ctx);
    throw new Error("A senha atual está incorreta.");
  }
  nova = String(nova || "");
  if (nova.length < SENHA_MIN) falha("A nova senha precisa ter pelo menos " + SENHA_MIN + " caracteres.");
  if (nova === String(atual)) falha("A nova senha precisa ser diferente da atual.");
  if (!/[A-Za-z]/.test(nova) || !/\d/.test(nova)) falha("Use letras e números na nova senha.");
  const eraProvisoria = !!usuarios[l].temp;
  usuarios[l] = criarRegistro_(nova, false);
  salvarUsuarios_(usuarios);
  cache.remove(chaveTent);
  registrarAcesso_(l, "SENHA TROCADA", eraProvisoria ? "Trocou a senha provisória" : "Trocou a própria senha", ctx);
  return true;
}

// ---- Administração (rode no editor; edite as duas linhas antes de executar) ----
// Depois de executar, APAGUE a senha temporária do código.
const NOVO_LOGIN = "";            // ex.: "coordenacao"
const SENHA_TEMPORARIA = "";      // senha provisória; a pessoa troca no 1º acesso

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
  console.log(nomes.length ? nomes.map(function (n) {
    return n + (u[n].temp ? " (senha temporária)" : "") + (ehAdmin_(n) ? " [admin]" : "");
  }).join("\n") : "Nenhum usuário.");
}

// Chamada pela página. Exige sessão válida.
function obterDados(token, forcar) {
  const login = validarSessao_(token);
  const cache = CacheService.getScriptCache();
  const guardado = cache.get(CACHE_CHAVE);
  let d = null;
  if (guardado) {
    d = JSON.parse(guardado);
    const idade = (Date.now() - d.geradoEmMs) / 1000;
    if (forcar && idade >= ATUALIZAR_MIN_SEGUNDOS) d = null;
  }
  if (!d) d = montarDados();
  d.admin = ehAdmin_(login);       // só controla a aba; o servidor confere de novo em obterLog
  d.modoTeste = !modoReal_();
  return d;
}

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
    cards.sort(function (a, b) { return b.diasNaFase - a.diasNaFase; });
    return { id: aba.id, nome: aba.nome, total: cards.length,
             atrasados: cards.filter(function (c) { return c.atrasado; }).length,
             criticos: cards.filter(function (c) { return c.critico; }).length, cards: cards };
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
    ' edges { node { id title createdAt fields { name field { id } value report_value }' +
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
    enviadoIso: Utilities.formatDate(new Date(c.createdAt), FUSO, "yyyy-MM-dd"),
    naFaseDesde: Utilities.formatDate(entrada, FUSO, "dd/MM/yyyy"),
    diasNaFase: dias,
    fase: fase.rotulo,
    atrasado: fase.limite > 0 && dias > fase.limite,
    critico: !!fase.critico && dias > fase.critico,
    parecer: FASES_PARECER.indexOf(fase.id) > -1,
    ajustes: fase.id === FASE_AJUSTE ? ajustesDoCard_(c.fields, 500) : [],
    linkEduCapes: fase.id === "100006" ? linkEduCapes_(c.fields) : "",
    retorno: FASES_PARECER.indexOf(fase.id) > -1 ? retornoDoAjuste_(c, entrada, 400) : null
  };
}

// "Voltou do ajuste": o card passou por Aguardando ajuste ANTES de entrar na pré-análise atual.
// Devolve o que foi pedido e o que o aluno informou ao reenviar (para conferir antes do parecer).
function retornoDoAjuste_(c, entradaFase, limite) {
  const h = (c.phases_history || []).filter(function (p) { return String(p.phase.id) === FASE_AJUSTE; })[0];
  if (!h || !h.lastTimeIn) return null;
  const quando = new Date(h.lastTimeIn);
  if (entradaFase && quando > entradaFase) return null;
  const cortar = function (t) { t = String(t || "").trim(); return limite && t.length > limite ? t.slice(0, limite).trim() + "…" : t; };
  const porNome = function (re) {
    const f = (c.fields || []).filter(function (x) { return re.test(x.name || ""); })[0];
    return f && f.value ? String(f.value).trim() : "";
  };
  const linkTxt = porNome(/link corrigido/i);
  const arq = porNome(/arquivo corrigido/i);
  const link = (linkTxt.match(/https?:\/\/[^\s"'<>\]]+/i) || [""])[0];
  return {
    desde: Utilities.formatDate(quando, FUSO, "dd/MM/yyyy"),
    pedidos: ajustesDoCard_(c.fields, limite).filter(function (a) { return !/ainda falta/i.test(a.rotulo); }),
    resposta: cortar(porNome(/descreva o que foi ajustado/i)),
    link: link,
    temArquivo: !!arq && arq !== "[]"
  };
}

// Link do produto no EduCAPES: primeiro o campo próprio; se vier vazio, qualquer URL do EduCAPES no card.
function linkEduCapes_(fields) {
  const achar = function (t) {
    const m = String(t || "").match(/https?:\/\/[^\s"'<>\]]*educapes[^\s"'<>\]]*/i);
    return m ? m[0].replace(/^http:/i, "https:") : "";
  };
  const direto = textoCampo(fields, CAMPO_LINK_EDUCAPES);
  if (achar(direto)) return achar(direto);
  for (let i = 0; i < (fields || []).length; i++) {
    const u = achar(fields[i].value);
    if (u) return u;
  }
  return "";
}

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
const FASES_PARECER = ["100001"];                   // só a pré-análise
const CAMPOS_OCULTOS = ["cpf", "email_para_contanto"]; // LGPD: nunca aparecem no painel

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
  const d = pipefy('query($id: ID!) { card(id: $id) { title createdAt pipe { id } current_phase { id }' +
    ' fields { name value report_value field { id type } } phases_history { phase { id } lastTimeIn } } }', { id: String(cardId) });
  if (!d.card || String(d.card.pipe.id) !== PIPE_ID) throw new Error("Card não pertence ao pipe.");
  return d.card;
}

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
  const naPreanalise = FASES_PARECER.indexOf(String(card.current_phase.id)) > -1;
  let retorno = null;
  if (naPreanalise) {
    const hp = (card.phases_history || []).filter(function (p) { return String(p.phase.id) === String(card.current_phase.id); })[0];
    retorno = retornoDoAjuste_(card, hp && hp.lastTimeIn ? new Date(hp.lastTimeIn) : null, 0);
    if (retorno) {   // arquivos corrigidos (links do Pipefy expiram; por isso só aqui, na hora)
      retorno.arquivos = [];
      (card.fields || []).forEach(function (f) {
        if (!/arquivo corrigido/i.test(f.name || "") || !f.value) return;
        try {
          JSON.parse(String(f.value)).forEach(function (u) {
            if (/^https:\/\//.test(u)) retorno.arquivos.push({ nome: decodeURIComponent(String(u).split("?")[0].split("/").pop() || "arquivo"), url: u });
          });
        } catch (e) {}
      });
    }
  }
  return {
    id: String(cardId), campos: itens, linhaTempo: linhaDoTempo_(cardId),
    parecer: naPreanalise,
    ajustes: String(card.current_phase.id) === FASE_AJUSTE ? ajustesDoCard_(card.fields, 0) : [],
    retorno: retorno
  };
}

// ---------------------------------------------------------------- linha do tempo (v3.4)
const NOMES_FASE = {
  "100010": "Formulário enviado pelo aluno", "100001": "Pré-análise (Coordenação)",
  "100002": "Avaliação do orientador", "100004": "Aguardando ajuste do aluno",
  "100003": "Reavaliação do ajuste", "100005": "Em cadastro no EduCAPES",
  "100006": "Aprovado", "100008": "Arquivado", "100007": "Rejeitado",
  "100009": "CPF não localizado"
};
// Consulta separada e protegida: se o Pipefy recusar algo, a janela abre sem a linha do tempo.
function linhaDoTempo_(cardId) {
  try {
    const d = pipefy('query($id: ID!) { card(id: $id) { phases_history { phase { id name } firstTimeIn lastTimeIn lastTimeOut duration } } }', { id: String(cardId) });
    const agora = new Date();
    const fmt = function (x) { return Utilities.formatDate(x, FUSO, "dd/MM/yyyy"); };
    const itens = [];
    ((d.card && d.card.phases_history) || []).forEach(function (p) {
      if (!p.firstTimeIn) return;
      const id = String(p.phase.id), ini = new Date(p.firstTimeIn);
      const ultEnt = p.lastTimeIn ? new Date(p.lastTimeIn) : ini, ultSai = p.lastTimeOut ? new Date(p.lastTimeOut) : null;
      const atual = !ultSai || ultEnt > ultSai, voltou = ultEnt - ini > 60000;
      const nome = NOMES_FASE[id] || String(p.phase.name || "").toLowerCase().replace(/(^|\s)\S/g, function (m) { return m.toUpperCase(); });
      if (atual && voltou && ultSai) {
        // voltou para esta fase: mostra a primeira passagem e a atual separadas
        itens.push({ t: ini, fase: nome, desde: fmt(ini), ate: fmt(ultSai), dias: Math.floor((ultSai - ini) / 86400000), atual: false, voltas: false });
        itens.push({ t: ultEnt, fase: nome, desde: fmt(ultEnt), ate: "", dias: Math.floor((agora - ultEnt) / 86400000), atual: true, voltas: true });
        return;
      }
      let dias;
      if (atual) dias = Math.floor((agora - ultEnt) / 86400000);
      else if (Number(p.duration) > 0) dias = Math.floor(Number(p.duration) / 86400);
      else dias = Math.floor((ultSai - ini) / 86400000);
      itens.push({ t: atual ? ultEnt : ini, fase: nome, desde: fmt(atual ? ultEnt : ini), ate: atual ? "" : fmt(ultSai),
                   dias: dias, atual: atual, voltas: voltou });
    });
    return itens.sort(function (a, b) { return a.t - b.t; }).map(function (x) {
      return { fase: x.fase, desde: x.desde, ate: x.ate, dias: Math.max(0, x.dias), atual: x.atual, voltas: x.voltas };
    });
  } catch (e) {
    console.error("Linha do tempo: " + e);
    return [];
  }
}

// DESATIVADA na v3.0: o link público não diz quem deu o parecer.
// Para religar (só em emergência), troque para true e volte o botão no Index.
const LINK_PUBLICO_ATIVO = false;
function obterLinkParecer(k, cardId) {
  validarSessao_(k);
  if (!LINK_PUBLICO_ATIVO) return { url: "" };
  const card = lerCardDoPipe(cardId);
  if (FASES_PARECER.indexOf(String(card.current_phase.id)) === -1) return { url: "" };
  const d = pipefy('mutation { configurePublicPhaseFormLink(input: { cardId: "' + String(cardId) +
    '", enable: true }) { url } }', {});
  return { url: (d.configurePublicPhaseFormLink && d.configurePublicPhaseFormLink.url) || "" };
}

// ---------------------------------------------------------------- PARECER PELO PAINEL (v3.0)
const FASE_PREANALISE = "100001";
const PARECER_CACHE = "painel_form_parecer_v2";   // v3.0.1: só decisão + comentário
const TIPOS_ESCOLHA = ["radio_vertical", "radio_horizontal", "select"];
const TIPOS_TEXTO = ["short_text", "long_text"];
const COMENTAR_NO_CARD = false;  // true = deixa comentário no card "Parecer X registrado por <login>"
// v3.0.1: o parecer mostra SÓ a decisão (Sim/Não/Ajustar) e os campos de comentário,
// justificativa ou ajuste. CPF, semestre, coautoria e outros dados do aluno que
// existem no formulário da fase ficam de fora (não aparecem e não são gravados).
// Se a regra automática errar algum campo, force aqui:
// { "id_do_campo": "nao" | "ajustar" | "sempre" | "ocultar" }   (rode mostrarCamposDoParecer para ver os ids)
const MOSTRAR_SE = {};
const RE_COMENTARIO = /coment|observa|parecer/i;   // aparece sempre (opcional)
const RE_JUSTIFICATIVA = /justific|motivo/i;        // aparece quando escolhe "Não"
const RE_AJUSTE = /ajust/i;                         // aparece quando escolhe "Ajustar"

function modoReal_() {
  return PropertiesService.getScriptProperties().getProperty("PARECER_MODO") === "real";
}
function classeOpcao_(o) {
  o = String(o || "").trim();
  if (/^n[ãa]o\b/i.test(o)) return "nao";
  if (/ajust/i.test(o)) return "ajustar";
  if (/^sim\b/i.test(o)) return "sim";
  return "outro";
}

// Campos do parecer que aparecem no painel (decisão + comentário/justificativa/ajuste).
function camposDoParecer_() {
  return todosCamposDaFase_().filter(function (c) { return c.exibir; });
}

// Todos os campos de escolha/texto da fase, marcando quais o painel exibe.
function todosCamposDaFase_() {
  const cache = CacheService.getScriptCache();
  const g = cache.get(PARECER_CACHE);
  if (g) return JSON.parse(g);
  const d = pipefy('query($id: ID!) { phase(id: $id) { fields { id label type required description options } } }', { id: FASE_PREANALISE });
  const lista = (d.phase.fields || []).filter(function (f) {
    return TIPOS_ESCOLHA.indexOf(f.type) > -1 || TIPOS_TEXTO.indexOf(f.type) > -1;
  });
  // A decisão é a pergunta de escolha com opções do tipo Sim / Não / Ajustar
  // (não a primeira que aparecer: o formulário antigo tem "Semestre", "Há coautoria?"...).
  const ehDecisao = function (f) {
    const ops = (f.options || []).map(classeOpcao_);
    return TIPOS_ESCOLHA.indexOf(f.type) > -1 && ops.indexOf("sim") > -1 &&
      (ops.indexOf("ajustar") > -1 || ops.indexOf("nao") > -1);
  };
  const candidatas = lista.filter(function (f) { return !MOSTRAR_SE[String(f.id)] && ehDecisao(f); });
  const decisaoF = candidatas.filter(function (f) { return /aprovad/i.test(f.label || ""); })[0] ||
    candidatas.filter(function (f) { return (f.options || []).map(classeOpcao_).indexOf("ajustar") > -1; })[0] ||
    candidatas[0];
  const decisaoId = decisaoF ? String(decisaoF.id) : "";
  const campos = lista.map(function (f) {
    const escolha = TIPOS_ESCOLHA.indexOf(f.type) > -1;
    const c = {
      id: String(f.id), rotulo: String(f.label || "").replace(/^\*\s*/, "").trim(),
      tipo: escolha ? "escolha" : "texto", longo: f.type === "long_text",
      obrigatorio: !!f.required, ajuda: String(f.description || "").trim().slice(0, 400),
      opcoes: escolha ? (f.options || []).map(String) : [], decisao: false, mostrarSe: "", exibir: false
    };
    const forcado = MOSTRAR_SE[c.id];
    if (forcado === "ocultar") return c;
    if (c.id === decisaoId) { c.decisao = true; c.exibir = true; return c; }
    if (escolha) return c;                                      // outras perguntas de escolha: fora
    if (forcado) { c.exibir = true; c.mostrarSe = forcado === "sempre" ? "" : forcado; }
    else if (RE_JUSTIFICATIVA.test(c.rotulo)) { c.exibir = true; c.mostrarSe = "nao"; }
    else if (RE_AJUSTE.test(c.rotulo)) { c.exibir = true; c.mostrarSe = "ajustar"; }
    else if (RE_COMENTARIO.test(c.rotulo)) { c.exibir = true; c.mostrarSe = ""; }
    if (c.exibir && !c.mostrarSe) c.obrigatorio = false;        // comentário livre é opcional
    return c;
  });
  cache.put(PARECER_CACHE, JSON.stringify(campos), 21600);
  return campos;
}

// Chamada ao abrir um cartão da pré-análise.
function obterFormParecer(token, cardId) {
  validarSessao_(token);
  const card = lerCardDoPipe(cardId);
  if (FASES_PARECER.indexOf(String(card.current_phase.id)) === -1) {
    return { disponivel: false, motivo: "Este produto não está mais na pré-análise. Clique em Atualizar." };
  }
  const feito = CacheService.getScriptCache().get("parecer_feito_" + cardId);
  if (feito) return { disponivel: false, motivo: "Parecer já registrado por " + feito + ". O Pipefy está processando." };
  return { disponivel: true, campos: camposDoParecer_(), modoTeste: !modoReal_() };
}

function validarRespostas_(respostas) {
  const campos = camposDoParecer_();
  const dec = campos.filter(function (f) { return f.decisao; })[0];
  if (!dec) throw new Error("Não encontrei a pergunta de decisão no formulário da pré-análise. Avise o NIT.");
  const valor = String(respostas[dec.id] || "").trim();
  if (dec.opcoes.indexOf(valor) === -1) throw new Error("Escolha uma das opções do parecer.");
  const classe = classeOpcao_(valor);
  const gravar = [];
  campos.forEach(function (f) {
    if (f.decisao) return;
    if (f.mostrarSe && f.mostrarSe !== classe) return;           // campo escondido para esta decisão
    const v = String(respostas[f.id] == null ? "" : respostas[f.id]).trim().slice(0, 5000);
    if (f.tipo === "escolha" && v && f.opcoes.indexOf(v) === -1) throw new Error('Opção inválida em "' + f.rotulo + '".');
    if ((f.obrigatorio || f.mostrarSe) && !v) throw new Error('Preencha "' + f.rotulo + '".');
    if (f.mostrarSe && f.tipo === "texto" && v.length < 10) throw new Error('Explique um pouco mais em "' + f.rotulo + '" (mínimo 10 caracteres).');
    if (v) gravar.push({ id: f.id, rotulo: f.rotulo, valor: v });
  });
  gravar.push({ id: dec.id, rotulo: dec.rotulo, valor: valor, decisao: true }); // decisão por ÚLTIMO
  return { decisao: valor, gravar: gravar };
}

// Chamada pelo botão "Confirmar e registrar".
function registrarParecer(token, cardId, respostas, ctx) {
  const login = validarSessao_(token);
  const avisoAparelho = comparaAparelho_(token, ctx);
  try {
    return registrarParecerInterno_(login, cardId, respostas, ctx, avisoAparelho);
  } catch (e) {
    registrarAcesso_(login, "PARECER NÃO REGISTRADO", "Card " + String(cardId || "").slice(0, 20) + " · " +
      String(e.message || e).slice(0, 300) + (avisoAparelho ? " · " + avisoAparelho : ""), ctx);
    throw e;
  }
}

function registrarParecerInterno_(login, cardId, respostas, ctx, avisoAparelho) {
  cardId = String(cardId || "");
  if (!/^\d+$/.test(cardId)) throw new Error("Card inválido.");
  respostas = respostas && typeof respostas === "object" ? respostas : {};
  const real = modoReal_();
  const quando = Utilities.formatDate(new Date(), FUSO, "dd/MM/yyyy HH:mm");
  const cache = CacheService.getScriptCache();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error("Outra pessoa está registrando um parecer agora. Tente de novo em alguns segundos.");
  let base, linhaLog;
  try {
    const feito = cache.get("parecer_feito_" + cardId);
    if (feito) throw new Error("Este produto acabou de receber parecer (" + feito + "). Clique em Atualizar.");
    const card = lerCardDoPipe(cardId);
    if (FASES_PARECER.indexOf(String(card.current_phase.id)) === -1) throw new Error("Este produto não está mais na pré-análise. Clique em Atualizar.");
    const r = validarRespostas_(respostas);
    base = {
      login: login, cardId: cardId, aluno: String(card.title || "").trim(),
      produto: textoCampo(card.fields, CAMPO_TITULO) || "(sem título)", decisao: r.decisao,
      textos: r.gravar.filter(function (g) { return !g.decisao; }).map(function (g) { return g.rotulo + ": " + g.valor; }).join("\n")
    };
    // O log é gravado ANTES de mexer no Pipefy: sem log, nada é enviado.
    linhaLog = registrarLog_(base, real ? "Gravando no Pipefy…" : "MODO TESTE — nada foi gravado no Pipefy", ctx, avisoAparelho);
    if (real) {
      const feitos = [];
      try {
        r.gravar.forEach(function (g) {
          const d = pipefy('mutation { updateCardField(input: { card_id: ' + JSON.stringify(cardId) +
            ', field_id: ' + JSON.stringify(g.id) + ', new_value: ' + JSON.stringify(g.valor) + ' }) { success } }', {});
          if (!d.updateCardField || !d.updateCardField.success) throw new Error('o Pipefy não confirmou "' + g.rotulo + '"');
          feitos.push(g.rotulo);
        });
      } catch (e) {
        atualizarLog_(linhaLog, "ERRO: " + String(e.message || e).slice(0, 300) +
          (feitos.length ? " (já gravado: " + feitos.join(", ") + ")" : " (nada gravado)"));
        alertar("Painel: falha ao registrar parecer", "Card " + cardId + " · usuário " + login + "\n" + e);
        throw new Error("Não foi possível registrar o parecer no Pipefy agora. O NIT foi avisado.");
      }
      cache.put("parecer_feito_" + cardId, login + " às " + quando.slice(11), 600);
    }
  } finally {
    lock.releaseLock();
  }

  let faseDepois = "";
  if (real) {
    if (COMENTAR_NO_CARD) {
      try {
        pipefy('mutation { createComment(input: { card_id: ' + JSON.stringify(cardId) + ', text: ' +
          JSON.stringify('Parecer "' + base.decisao + '" registrado pelo Painel da coordenação. Usuário: ' + login + " · " + quando) +
          ' }) { comment { id } } }', {});
      } catch (e) { console.error("Comentário: " + e); }
    }
    // Espera a automação do Pipefy mover o card (até ~10 s).
    for (let i = 0; i < 4 && !faseDepois; i++) {
      Utilities.sleep(2500);
      try {
        const c = pipefy('query($id: ID!) { card(id: $id) { current_phase { id name } } }', { id: cardId }).card;
        if (String(c.current_phase.id) !== FASE_PREANALISE) faseDepois = String(c.current_phase.name || "");
      } catch (e) { break; }
    }
    CacheService.getScriptCache().remove(CACHE_CHAVE);
    atualizarLog_(linhaLog, faseDepois ? "OK — card foi para: " + faseDepois
      : "OK — campos gravados; card ainda na pré-análise após 10 s (conferir automação)");
  }
  registrarAcesso_(login, real ? "PARECER REGISTRADO" : "PARECER (MODO TESTE)", '"' + base.decisao + '" · card ' + cardId +
    (faseDepois ? " · foi para: " + faseDepois : "") + (avisoAparelho ? " · " + avisoAparelho : ""), ctx);
  return { ok: true, teste: !real, decisao: base.decisao, por: login, quando: quando, faseDepois: faseDepois };
}

// ---------------------------------------------------------------- LOG (planilha privada do administrador)
const LOG_CABECALHO = ["Data e hora", "Usuário", "Card", "Aluno(a)", "Produto", "Decisão", "Justificativa / ajuste", "Resultado",
  "IP (informado pelo navegador)", "Aparelho (ID)", "Navegador / sistema", "Observação de segurança"];
const LOG_COLS_PAINEL = 8;   // o painel só lê as 8 primeiras colunas

function planilhaLog_() {
  const p = PropertiesService.getScriptProperties();
  const id = p.getProperty("LOG_PLANILHA_ID");
  let ss = null;
  if (id) { try { ss = SpreadsheetApp.openById(id); } catch (e) { ss = null; } }
  if (!ss) {
    ss = SpreadsheetApp.create("EduCAPES - Log de pareceres do painel (NÃO COMPARTILHAR)");
    p.setProperty("LOG_PLANILHA_ID", ss.getId());
    const sh0 = ss.getSheets()[0];
    sh0.setName("Log");
    sh0.appendRow(LOG_CABECALHO);
    sh0.setFrozenRows(1);
    sh0.getRange(1, 1, 1, LOG_CABECALHO.length).setFontWeight("bold");
  }
  return ss.getSheetByName("Log") || ss.getSheets()[0];
}
// Evita que texto digitado vire fórmula na planilha (=, +, -, @).
function celula_(v) { v = String(v == null ? "" : v); return /^[=+\-@]/.test(v) ? "'" + v : v; }

function registrarLog_(b, resultado, ctx, aviso) {
  try {
    const sh = planilhaLog_();
    if (sh.getLastColumn() < LOG_CABECALHO.length) {   // planilha criada na v3.0: completa o cabeçalho
      sh.getRange(1, 1, 1, LOG_CABECALHO.length).setValues([LOG_CABECALHO]).setFontWeight("bold");
    }
    const c = limparCtx_(ctx);
    sh.appendRow([Utilities.formatDate(new Date(), FUSO, "dd/MM/yyyy HH:mm:ss"), b.login, b.cardId, b.aluno,
      b.produto, b.decisao, b.textos, resultado, c.ip || "não informado", c.aparelho || "não informado", c.nav, aviso || ""].map(celula_));
    return sh.getLastRow();
  } catch (e) {
    alertar("Painel: falha ao gravar o log de pareceres", String(e));
    throw new Error("Não foi possível gravar o registro do parecer. Nada foi enviado ao Pipefy. O NIT foi avisado.");
  }
}
function atualizarLog_(linha, texto) {
  try { if (linha) planilhaLog_().getRange(linha, 8).setValue(celula_(texto)); }
  catch (e) { console.error("Log: " + e); }
}

// ---------------------------------------------------------------- ACESSOS (aba só na planilha)
const ACESSOS_CABECALHO = ["Data e hora", "Usuário", "Evento", "Detalhe", "IP (informado pelo navegador)", "Aparelho (ID)", "Navegador / sistema"];

// O navegador manda { ip, aparelho, nav }. Tudo é conferido: o que vier fora do formato é descartado.
function limparCtx_(ctx) {
  ctx = ctx && typeof ctx === "object" ? ctx : {};
  const ip = String(ctx.ip || ""), ap = String(ctx.aparelho || "");
  return {
    ip: /^[0-9a-fA-F:.]{3,45}$/.test(ip) ? ip : "",
    aparelho: /^[a-z0-9]{6,40}$/i.test(ap) ? ap : "",
    nav: String(ctx.nav || "").replace(/[\r\n\t]/g, " ").slice(0, 120)
  };
}
function abaAcessos_() {
  const ss = planilhaLog_().getParent();
  let sh = ss.getSheetByName("Acessos");
  if (!sh) {
    sh = ss.insertSheet("Acessos");
    sh.appendRow(ACESSOS_CABECALHO);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, ACESSOS_CABECALHO.length).setFontWeight("bold");
  }
  return sh;
}
// Nunca lança erro: falha no registro de acesso não pode travar o painel.
function registrarAcesso_(login, evento, detalhe, ctx) {
  try {
    const c = limparCtx_(ctx);
    abaAcessos_().appendRow([Utilities.formatDate(new Date(), FUSO, "dd/MM/yyyy HH:mm:ss"),
      normalizarLogin_(login) || "(em branco)", evento, detalhe || "", c.ip || "não informado",
      c.aparelho || "não informado", c.nav].map(celula_));
  } catch (e) { console.error("Acessos: " + e); }
}
// Compara o aparelho/IP do momento com os do login daquela sessão.
function comparaAparelho_(token, ctx) {
  try {
    const g = CacheService.getScriptCache().get("sessctx_" + String(token || ""));
    if (!g) return "";
    const ini = JSON.parse(g), agora = limparCtx_(ctx), avisos = [];
    if (ini.aparelho && agora.aparelho && ini.aparelho !== agora.aparelho) avisos.push("APARELHO DIFERENTE do login (" + ini.aparelho + ")");
    if (ini.ip && agora.ip && ini.ip !== agora.ip) avisos.push("IP diferente do login (" + ini.ip + ")");
    return avisos.join(" · ");
  } catch (e) { return ""; }
}

// Aba "Log" do painel: só administradores.
function obterLog(token, ctx) {
  const login = validarSessao_(token);
  if (!ehAdmin_(login)) {
    registrarAcesso_(login, "LOG NEGADO", "Usuário sem permissão tentou abrir o log", ctx);
    throw new Error("Acesso restrito ao administrador.");
  }
  const sh = planilhaLog_();
  const url = sh.getParent().getUrl();
  const ult = sh.getLastRow();
  if (ult < 2) return { linhas: [], total: 0, url: url };
  const ini = Math.max(2, ult - 299);
  const vals = sh.getRange(ini, 1, ult - ini + 1, LOG_COLS_PAINEL).getDisplayValues().reverse();
  return {
    total: ult - 1, url: url,
    linhas: vals.map(function (v) {
      return { data: v[0], usuario: v[1], card: v[2], aluno: v[3], produto: v[4], decisao: v[5], texto: v[6], resultado: v[7] };
    })
  };
}

// ---- Administração da v3.0 (rodar no editor) ----
// 1x: cria a planilha do log e pede a autorização nova (Planilhas).
function prepararLog() {
  const sh = planilhaLog_();
  abaAcessos_();
  console.log("Log pronto: " + sh.getParent().getUrl() + "\nNÃO compartilhe esta planilha.");
}
// Mostra os campos do formulário da pré-análise e quando cada um aparece.
function mostrarCamposDoParecer() {
  CacheService.getScriptCache().remove(PARECER_CACHE);
  todosCamposDaFase_().forEach(function (c) {
    console.log((c.decisao ? "[DECISÃO] " : "") + c.rotulo + "  | id: " + c.id + " | tipo: " + c.tipo +
      (c.obrigatorio ? " | obrigatório" : "") + " | aparece: " +
      (!c.exibir ? "NÃO (oculto no painel)" : c.decisao ? "sempre" : (c.mostrarSe || "sempre")) +
      (c.opcoes.length ? " | opções: " + c.opcoes.join(" / ") : ""));
  });
  console.log("Modo atual: " + (modoReal_() ? "REAL (grava no Pipefy)" : "TESTE (só log)"));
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

function testarPainel() {
  const d = montarDados();
  d.abas.forEach(function (a) { console.log(a.nome + ": " + a.total + " (atrasados: " + a.atrasados + ")"); });
  console.log("Gerado em " + d.geradoEm);
}