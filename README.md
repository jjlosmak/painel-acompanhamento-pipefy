# 📋 Painel de Acompanhamento (Pipefy → coordenação)

**Um painel web com login que dá à coordenação de um mestrado o "quadro do pipe" que ela não tem: em que etapa está cada produto acadêmico, quem está parado e há quantos dias. Na etapa dela, a coordenação dá o parecer ali mesmo, e cada decisão fica registrada com o login de quem a deu. Tudo isso sem precisar de conta no Pipefy.**

![Google Apps Script](https://img.shields.io/badge/Google%20Apps%20Script-4285F4?style=flat-square&logo=google&logoColor=white)
![Pipefy](https://img.shields.io/badge/Pipefy-API%20GraphQL-1C1F5C?style=flat-square)
![JavaScript](https://img.shields.io/badge/HTML%20%2F%20CSS%20%2F%20JS-puro-F7DF1E?style=flat-square&logo=javascript&logoColor=black)
![LGPD](https://img.shields.io/badge/LGPD-sem%20CPF%20nem%20e--mail-2f7d4f?style=flat-square)
![Testes](https://github.com/jjlosmak/painel-acompanhamento-pipefy/actions/workflows/testes.yml/badge.svg)

### ▶️ [Abrir a demonstração](https://jjlosmak.github.io/painel-acompanhamento-pipefy/)
<sub>Login <b>demo</b> e senha <b>demo1234</b>. Dados fictícios: dá para dar parecer, ver o card mudar de etapa e conferir o log, mas nada é salvo.</sub>

> 🚀 **Status:** pronto e funcionando com dados reais. Já lê **mais de 50 cards** do pipe em produção, com etapas, prazos, ajustes e parecer funcionando. Está em fase de apresentação à coordenação antes de entrar em uso.

![Etapa da coordenação, com resumo no topo, filtros e cartões atrasados destacados](docs/preanalise.png)

---

## O problema

Os produtos acadêmicos dos alunos de um mestrado profissional (guias, cursos, aplicativos, protocolos) passam por um pipe no Pipefy até serem registrados no **EduCAPES**, a plataforma de recursos educacionais da CAPES. As etapas são pré-análise, parecer do orientador, ajustes do aluno e cadastro.

Só que **a coordenação não usa o Pipefy**:

- **Limite de usuários:** o Pipefy restringe a entrada de novos usuários, então não dava para dar acesso a todo mundo que precisa acompanhar.
- **Tudo chegava por e-mail**, misturado com o resto da caixa. Sem o quadro do pipe, não havia como ver o todo: o que está em pré-análise, o que está com o orientador, o que foi aprovado e quem está parado há dias.
- **Responder por e-mail não registra nada:** a decisão só move o card quando é dada pelo formulário do Pipefy, e isso gerava idas e vindas.
- **O link público do formulário não diz quem respondeu.** Para uma decisão acadêmica, saber quem aprovou importa.

**Em uma frase:** dar à coordenação o quadro do pipe que ela não tem, simples e à prova de erro, com o parecer da etapa dela registrado em nome de quem decidiu.

## A solução

| | |
|---|---|
| ![Detalhe do produto que voltou do ajuste, com a linha do tempo](docs/detalhe.png) | ![Confirmação antes de registrar o parecer](docs/confirmar.png) |
| **Tudo sobre o produto num clique**, já sem CPF e sem e-mail. Se ele **voltou do ajuste**, o topo mostra o que foi pedido e o que o aluno disse que corrigiu. A **linha do tempo** mostra por onde ele passou e quanto tempo ficou em cada etapa. | **Parecer dentro do painel**: Sim, Não ou Ajustar, com justificativa obrigatória quando é Não ou Ajustar. Antes de enviar, uma tela de confirmação explica o que vai acontecer, porque pelo painel não dá para desfazer. |
| ![Parecer registrado e card movido de etapa](docs/parecer-registrado.png) | ![Log de pareceres, só para o administrador](docs/log.png) |
| O script grava os campos no card e **o Pipefy segue o fluxo normal**, com as mesmas automações do formulário. O painel espera o card mudar de etapa e avisa para onde ele foi. | **Log de pareceres** (só para o administrador): quem deu cada parecer, quando, a decisão, a justificativa e o resultado. |
| ![Modo lista com calendário de envios](docs/lista-calendario.png) | ![Versão mobile no tema escuro](docs/mobile-escuro.png) |
| **Grade ou lista**, filtros por orientador e aluno, quatro ordenações e um **calendário** que mostra quantos produtos chegaram em cada dia. | **Funciona no celular**, respeita o **tema escuro** e tem botão para **aumentar a letra**. |

E mais alguns detalhes pensados para quem não é da área de tecnologia:

- **Atraso em dois níveis:** "Atrasado" depois do prazo da etapa e "Muito atrasado" depois de um limite crítico, ambos configuráveis por fase.
- **Resumo no topo:** quantos produtos aguardam o parecer, quantos voltaram do ajuste e quantos estão atrasados.
- **Boas-vindas no primeiro acesso**, em 3 passos, que podem ser revistos pelo botão "Ajuda".
- **Rascunho do parecer:** se a janela fechar no meio, o texto fica guardado por 7 dias naquele navegador.
- **Aviso de dados velhos:** se a última leitura do Pipefy tiver mais de 2 horas, o painel avisa e oferece atualizar.

## Arquitetura

```mermaid
flowchart LR
    C["Coordenação<br/>(navegador)"] -- login e senha --> W["App da Web<br/>Apps Script"]
    W -- sessão válida --> D["Dados das etapas<br/>(cache de 1 h)"]
    T["Gatilho a cada hora"] --> W
    W -- "GraphQL: leitura" --> P[("Pipefy")]
    W -- "parecer: grava os campos<br/>(decisão por último)" --> P
    W -- "antes de gravar" --> L[("Planilha privada<br/>Log e Acessos")]
```

- **Apps Script com HTML, CSS e JS puro:** gratuito, roda na conta institucional e não precisa de servidor nem de biblioteca externa.
- **O formulário do parecer é lido do próprio Pipefy:** o painel acha sozinho a pergunta de decisão (Sim, Não ou Ajustar) e os campos de justificativa e ajuste, e esconde do formulário os dados do aluno.
- **Log primeiro, Pipefy depois:** se o registro no log falhar, nada é enviado ao Pipefy. A decisão é o último campo gravado, para as automações só dispararem com tudo preenchido.
- **Modo de teste:** sem a propriedade `PARECER_MODO=real`, o parecer vai só para o log. Dá para validar com a coordenação sem mexer em nenhum card.
- **Cache com atualização a cada hora:** a página abre rápido e o Pipefy não é consultado a cada clique. O botão "Atualizar" relê na hora, com intervalo mínimo de 2 minutos.
- **Tentativas automáticas** quando o Pipefy responde 429 ou 5xx, e **alerta por e-mail** se algo falhar, no máximo um por hora.

## Segurança e LGPD

O painel mostra nome de aluno, título do produto e orientador, e grava decisões. Por isso tem **login de verdade** e **auditoria**:

- 🔐 **Senhas nunca em texto:** guarda `SHA-256(sal:senha)` repetido 1.000 vezes, com um sal único por usuário.
- ⏳ **Sessão de 6 horas** guardada só no servidor. O navegador mantém o token em `sessionStorage`, que some ao fechar a aba.
- 🚫 **Bloqueio de 15 minutos** depois de 5 senhas erradas seguidas.
- 🔑 **Senha provisória:** usuário novo ou com senha redefinida não recebe **nenhum dado** até trocar a senha. Quem garante isso é o servidor, não a tela.
- 🧾 **Auditoria de acessos:** logins certos e errados, bloqueios, saídas, trocas de senha e pareceres recusados ficam numa aba privada, com aparelho, navegador e IP. Se o parecer vier de um aparelho diferente do login, o log marca. A senha nunca é gravada.
- 🛡️ **Nada vira fórmula:** texto digitado que comece com `=`, `+`, `-` ou `@` é gravado como texto na planilha do log.
- 🔒 **Log só para o administrador:** o servidor confere de novo a permissão, não basta esconder a aba.
- 🙈 **CPF e e-mail do aluno nunca saem do servidor.**
- 🧱 **Pipe fixo:** só aceita cards do pipe configurado, com id numérico, e só aceita parecer de card que ainda esteja na pré-análise.
- 👥 **Um parecer por vez:** `LockService` impede dois pareceres simultâneos no mesmo card.

## Testes

Os testes automáticos rodam o `Code.gs` **original** no Node, simulando os serviços do Google. São 15 testes, que conferem:

- **Login e senha:** a senha é guardada só como hash com sal, o login certo entra e o errado não, o bloqueio entra depois de 5 erros, a senha provisória não entrega dados até ser trocada e sair encerra a sessão.
- **Etapas:** o atraso em dois níveis e a identificação de quem pediu o ajuste.
- **Parecer:** só aceita as opções do formulário, exige justificativa de pelo menos 10 caracteres, não grava campos de outra decisão e grava a decisão por último.
- **Log e auditoria:** texto digitado não vira fórmula, IP e aparelho fora do formato são descartados e a aba de log é só para o administrador.

```bash
npm test
```

## Aprendizados que viraram regra

Este painel faz parte de um ecossistema de scripts em volta do mesmo pipe, que inclui a [busca de aluno por CPF](https://github.com/jjlosmak/integracao-pipefy-apps-script), lembretes automáticos e a sincronização com uma planilha. Alguns incidentes reais viraram regras de operação:

1. **Mover um card para trás reenvia e-mails reais.** Nunca se testa assim.
2. **Código colado no projeto errado do Apps Script sobrescreve outro em silêncio**, e a automação do Pipefy continua registrando "Sucesso". Por isso cada projeto tem nome claro e é conferido antes de colar.
3. **Publicar sempre por "Nova versão"**, nunca por "Nova implantação", para manter a URL.
4. **Em campos de conexão do Pipefy, o valor bruto é um id.** Para texto legível, use `report_value`.
5. **O link público do formulário não identifica quem respondeu.** Por isso o parecer passou a ser dado dentro do painel, com login.

## Como instalar

1. Crie um projeto em [script.new](https://script.new) com `Code.gs` e um arquivo HTML chamado `Index` (os dois estão em [`apps-script/`](apps-script/)).
2. Em **Propriedades do script**, cadastre `PIPEFY_TOKEN`.
3. No topo do `Code.gs`, troque `PIPE_ID`, os ids das fases em `ABAS` e os `field_id` dos campos. Em `ADMINS`, coloque o login de quem pode ver o log.
4. Rode `prepararLog` uma vez (cria a planilha privada do log) e `mostrarCamposDoParecer` para conferir quais campos aparecem no parecer.
5. Para criar um usuário, preencha `NOVO_LOGIN` e `SENHA_TEMPORARIA`, rode `criarUsuario` e **apague a senha do código** em seguida.
6. Rode `instalarAtualizacaoHoraria` uma vez e `testarPainel` para conferir as contagens.
7. Implante como **App da Web** (executar como você, acesso: qualquer pessoa). A página só mostra o login, e nenhum dado sai sem sessão válida.
8. Quando a coordenação aprovar, cadastre `PARECER_MODO=real` para os pareceres passarem a ser gravados no Pipefy.

---

Feito por [Jerônimo](https://github.com/jjlosmak) · automação de processos e IA aplicada. Ids, nomes e dados desta versão pública são fictícios.
