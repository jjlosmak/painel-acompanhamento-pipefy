# 📋 Painel de Acompanhamento (Pipefy → coordenação)

**Um painel web, só de leitura e com login, que mostra à coordenação de um mestrado o "quadro do pipe" que ela não tem: em que etapa está cada produto acadêmico, quem está parado e há quantos dias. Tudo isso sem precisar de conta no Pipefy.**

![Google Apps Script](https://img.shields.io/badge/Google%20Apps%20Script-4285F4?style=flat-square&logo=google&logoColor=white)
![Pipefy](https://img.shields.io/badge/Pipefy-API%20GraphQL-1C1F5C?style=flat-square)
![JavaScript](https://img.shields.io/badge/HTML%20%2F%20CSS%20%2F%20JS-puro-F7DF1E?style=flat-square&logo=javascript&logoColor=black)
![LGPD](https://img.shields.io/badge/LGPD-sem%20CPF%20nem%20e--mail-2f7d4f?style=flat-square)
![Testes](https://github.com/jjlosmak/painel-acompanhamento-pipefy/actions/workflows/testes.yml/badge.svg)

### ▶️ [Abrir a demonstração](https://jjlosmak.github.io/painel-acompanhamento-pipefy/)
<sub>Login <b>demo</b> · senha <b>demo1234</b>. Dados fictícios, nada é salvo.</sub>

> 🚀 **Status:** pronto e funcionando com dados reais. Já lê **mais de 50 cards** do pipe em produção, com toda a lógica de etapas, prazos e ajustes ativa. Está em fase de apresentação à coordenação antes de entrar em uso.

![Aba "Com o orientador", com cartões atrasados destacados](docs/orientador.png)

---

## O problema

Os produtos acadêmicos dos alunos de um mestrado profissional (guias, cursos, aplicativos, protocolos) passam por um pipe no Pipefy até serem registrados no **EduCAPES**, a plataforma de recursos educacionais da CAPES. As etapas são triagem, parecer do orientador, ajustes do aluno e cadastro.

Só que **a coordenação não usa o Pipefy**:

- **Limite de usuários:** o Pipefy restringe a entrada de novos usuários, então não dava para simplesmente dar acesso a todo mundo que precisa acompanhar.
- **Tudo chegava por e-mail**, misturado com o resto da caixa. Sem o quadro do pipe, não havia como ver o todo: o que está em triagem, o que está com o orientador, o que foi aprovado e quem está parado há dias.
- **Responder por e-mail não registra nada:** a decisão só move o card quando é dada pelo formulário do Pipefy, e isso gerava idas e vindas.

**Em uma frase:** dar à coordenação o quadro do pipe que ela não tem, só para leitura, simples e com um caminho direto para o parecer na etapa dela.

## A solução

| | |
|---|---|
| ![Pré-análise](docs/preanalise.png) | ![Detalhe do produto com botão de parecer](docs/detalhe.png) |
| **Abas por etapa**, com o total e quantos estão **atrasados** em cada uma (o prazo é configurável por fase). Os cartões vêm ordenados por quem está parado há mais tempo. | **Formulário completo** do aluno num clique, já sem CPF e sem e-mail. Na etapa de parecer, um botão gera o **link público da fase** e a decisão é registrada no próprio Pipefy. |
| ![Ajustes pedidos](docs/ajuste.png) | ![Versão mobile no tema escuro](docs/mobile-escuro.png) |
| **O que falta ajustar** aparece em destaque, indicando se o pedido veio do orientador ou da equipe. | **Funciona no celular** e respeita o **tema escuro** do sistema. |

Também tem busca por produto, aluno ou orientador, um botão "Ver e-mail" que abre a busca pelo nome do aluno no Gmail, e um link direto para o EduCAPES nos produtos aprovados.

## Arquitetura

```mermaid
flowchart LR
    C["Coordenação<br/>(navegador)"] -- login e senha --> W["App da Web<br/>Apps Script"]
    W -- sessão válida --> D["Dados das abas<br/>(cache de 1 h)"]
    T["Gatilho a cada hora"] --> W
    W -- "GraphQL (só leitura)" --> P[("Pipefy")]
    W -. "único ponto de escrita:<br/>gerar link público da fase" .-> P
```

- **Apps Script com HTML, CSS e JS puro:** gratuito, roda na conta institucional e não precisa de servidor nem de biblioteca externa.
- **Cache com atualização a cada hora:** a página abre rápido e o Pipefy não é consultado a cada clique. O botão "Atualizar" relê na hora, com intervalo mínimo de 2 minutos para não estourar a cota da API.
- **Tentativas automáticas** quando o Pipefy responde 429 ou 5xx, esperando 2 s, 5 s e 10 s.
- **Alerta por e-mail** se a leitura falhar, no máximo um por hora.

## Segurança e LGPD

O painel mostra nome de aluno, título do produto e orientador. Por isso tem **login de verdade**, e não um link secreto:

- 🔐 **Senhas nunca em texto:** guarda `SHA-256(sal:senha)` repetido 1.000 vezes, com um sal único por usuário.
- ⏳ **Sessão de 6 horas** guardada só no servidor. O navegador mantém o token em `sessionStorage`, que some ao fechar a aba.
- 🚫 **Bloqueio de 15 minutos** depois de 5 senhas erradas seguidas.
- 🔑 **Senha provisória:** usuário novo ou com senha redefinida não recebe **nenhum dado** até trocar a senha. Quem garante isso é o servidor, não a tela.
- 🙈 **CPF e e-mail do aluno nunca saem do servidor.**
- 🧱 **Pipe fixo:** o detalhe recusa qualquer card que não seja do pipe configurado e só aceita id numérico.
- 👀 **Somente leitura:** a coordenação não move cards. A decisão passa pelo formulário do Pipefy, que já dispara as automações certas.

## Testes

Os testes automáticos rodam o `Code.gs` **original** no Node, simulando os serviços do Google, e conferem:

- que a senha é guardada só como hash com sal;
- login certo e login errado;
- o bloqueio depois de 5 erros;
- que a senha provisória não entrega dados até ser trocada;
- que sair encerra a sessão;
- o cálculo de atraso por prazo da fase;
- a identificação de quem pediu o ajuste;
- que o nome do orientador vem do texto legível, e não do id da conexão.

```bash
npm test
```

## Aprendizados que viraram regra

Este painel faz parte de um ecossistema de scripts em volta do mesmo pipe, que inclui a [busca de aluno por CPF](https://github.com/jjlosmak/integracao-pipefy-apps-script), lembretes automáticos e a sincronização com uma planilha. Alguns incidentes reais viraram regras de operação:

1. **Mover um card para trás reenvia e-mails reais.** Nunca se testa assim.
2. **Código colado no projeto errado do Apps Script sobrescreve outro em silêncio**, e a automação do Pipefy continua registrando "Sucesso". Por isso cada projeto tem nome claro e é conferido antes de colar.
3. **Publicar sempre por "Nova versão"**, nunca por "Nova implantação", para manter a URL.
4. **Em campos de conexão do Pipefy, o valor bruto é um id.** Para texto legível, use `report_value`.

## Como instalar

1. Crie um projeto em [script.new](https://script.new) com `Code.gs` e um arquivo HTML chamado `Index` (os dois estão em [`apps-script/`](apps-script/)).
2. Em **Propriedades do script**, cadastre `PIPEFY_TOKEN`.
3. No topo do `Code.gs`, troque `PIPE_ID`, os ids das fases em `ABAS` e os `field_id` dos campos.
4. Para criar um usuário, preencha `NOVO_LOGIN` e `SENHA_TEMPORARIA`, rode `criarUsuario` e **apague a senha do código** em seguida.
5. Rode `instalarAtualizacaoHoraria` uma vez e `testarPainel` para conferir as contagens.
6. Implante como **App da Web** (executar como você, acesso: qualquer pessoa). A página só mostra o login, e nenhum dado sai sem sessão válida.

---

Feito por [Jerônimo](https://github.com/jjlosmak) · automação de processos e IA aplicada. Ids, nomes e dados desta versão pública são fictícios.
