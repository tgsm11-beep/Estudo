# Painel de Estudo — TRT RS (AJAJ + TJAA)

Aplicação web completa para acompanhamento de estudos, controle de questões por ciclo, revisão inteligente, matriz por bloco e plano de estudos (30 semanas), integrada ao Google Sheets e pronta para publicação na **Vercel**.

## Recursos incluídos

- **Visão Geral (Dashboard)**: KPIs gerais, resumo da meta de semanas, gráfico combinado de evolução entre ciclos (com ganho médio em filtros revisados), gráfico de composição (seguros × com dúvida × erros), ranking interativo por matéria e comparativo entre Blocos A, B e C.
- **Meta & Ritmo**: meta ajustável de semanas para fechar o edital (`studyGoal` salvo por perfil no navegador sem redeploy), cálculo de ritmo necessário (blocos/semana e horas estimadas vs. disponíveis), cobertura restante por matéria e cronograma semanal intercalado com lançamento rápido do Ciclo 1.
- **Múltiplos Perfis (Multi-planilha)**: suporte a vários concursos/planilhas via `config.js`, importação em JSON dentro de **⚙ Sincronização & Perfis**, troca rápida no seletor do topo ou por URL (`?perfil=id`), com fila local, meta e Apps Script isolados por perfil.
- **Registro de Questões**: exploração completa de todas as matérias, filtros e blocos da aba `Registro de Questões`, com busca instantânea, filtros combinados, visualização de ciclos e lançamento/edição em 1 clique.
- **Revisão & Pontos Fracos**: fila priorizada automaticamente combinando aproveitamento abaixo da meta, acertos com dúvida, queda entre ciclos e tempo desde a última resolução.
- **Controle por Bloco**: matriz comparativa fiel dos Blocos A, B e C para matérias específicas e básicas (incluindo indicação de `SEM FILTRO` e nota de Legislações Correlatas).
- **Plano de Estudos (Semanas 1 a 30)**: visualização e edição das sessões diárias das 3 abas `Plano de Estudos (1/3)`, `(2/3)` e `(3/3)`.
- **Leitura ao vivo + Escrita segura na planilha**: grava apenas as células de entrada (`Data`, `Acertos Seguros`, `Com Dúvida`, `Erros` no Registro; e `Atividades`, `Questões`, `Tempo`, `Check` no Plano), preservando 100% das fórmulas da planilha.

## Desenvolvimento local

```bash
npm run dev
```

Acesse `http://localhost:3000`.

## Como ativar a gravação direta na planilha Google Sheets

A leitura da planilha funciona imediatamente ao vivo via `/api/sheets`. Para gravar novos lançamentos e edições direto na planilha:

### Opção 1 — Google Apps Script (recomendado, 2 minutos, zero configuração de nuvem)
1. Abra a planilha no Google Sheets e vá em **Extensões → Apps Script**.
2. Cole o conteúdo de [`apps-script/Code.gs`](apps-script/Code.gs) (também disponível com 1 clique no botão **⚙ Sincronização** dentro do app).
3. Clique em **Implantar → Nova implantação → App da Web**:
   - **Executar como**: Eu
   - **Quem pode acessar**: Qualquer pessoa
4. Copie a URL gerada (`https://script.google.com/macros/s/.../exec`) e:
   - Cole em **⚙ Sincronização** no Painel, **ou**
   - Salve na variável de ambiente `APPS_SCRIPT_URL` no projeto da Vercel (para valer automaticamente em todos os dispositivos).

### Opção 2 — Google Service Account (na Vercel)
1. Defina a variável de ambiente `GOOGLE_SERVICE_ACCOUNT_JSON` na Vercel com o JSON da conta de serviço.
2. Compartilhe a planilha como **Editor** com o e-mail da conta de serviço (`client_email`).

## Relatório diário por e-mail & Criação de Nova Planilha (Apps Script v2)
O arquivo [`apps-script/Code.gs`](apps-script/Code.gs) (também copiável com 1 clique em **⚙ Sincronização & Perfis**) agora inclui:
- **Disparo automático configurável pelo app**: na aba **Meta & Ritmo**, escolha a frequência (**Diário**, **Dias de estudo**, **Seg a Sex**, **Semanal** ou **Pausado**), os dias da semana, o e-mail destinatário e o horário, e clique em **Salvar e agendar disparos** ou **Enviar e-mail agora**.
- **Criar Cronograma do Zero + Nova Planilha no Google Sheets**: pelo botão **+ Novo Cronograma / Planilha**, informe o nome do estudante, envie o **edital em PDF** (extração automática via `/api/parse-edital`), ajuste o tempo diário para recalcular automaticamente as semanas e o prazo final, e crie a planilha completa direto no seu Google Drive (`Início`, `Registro de Questões` com 10 ciclos e fórmulas, `Controle por Bloco` e `Plano de Estudos` já preenchido), abrindo o novo perfil imediatamente no painel.
- Caso já tenha implantado uma versão anterior do `Code.gs`, atualize o código no Apps Script e publique uma **Nova versão** da implantação Web App para habilitar `configureEmail`, `sendEmailNow` e `createSpreadsheet`.


