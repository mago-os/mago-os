# Manual de operação

Como publicar, voltar uma versão, restaurar o backup, trocar chaves e o que fazer se o sistema cair. Escrito à mão e testado na prática.

| Assunto | Onde está hoje | Entra em |
| --- | --- | --- |
| Quadro de tarefas (colunas, campos e automações) | [quadro.md](quadro.md) | Já existe |
| Verificação automática no GitHub (o que roda e o que fazer se falhar) | [verificacao.md](verificacao.md) | Já existe |
| Acesso de administração à VPS02 (usuários, SSH, Tailscale, firewall) | [acesso-vps.md](acesso-vps.md) | Já existe |
| Infraestrutura da VPS02 e como remontar do zero | [infra/vps02/README.md](../../infra/vps02/README.md) | Já existe |
| Backup e restauração do banco (B2) | [backup.md](backup.md) | Já existe |
| Publicar e voltar uma versão no teste | [publicacao.md](publicacao.md) | Já existe |
| Produção: publicar com a aprovação do Sandro, voltar e ver o estado | [producao.md](producao.md) | Já existe |
| Segredos: ambientes, identidades e como criar ou trocar | [segredos.md](segredos.md) | Já existe |
| Monitoramento e o que fazer se cair | [monitoramento.md](monitoramento.md) | Já existe |
| Login: primeiro acesso, trocar e-mail, destravar, cliente do Google | [acesso.md](acesso.md) | Já existe |
| Auditoria: cópia travada, verificação e o que fazer se falhar | [auditoria.md](auditoria.md) | Já existe |
| Agentes externos: ligar (Hermes, Claude no Mac), trocar a chave e desligar | [agentes.md](agentes.md) | Já existe |
| Anexos: depósito, antivírus, CORS, espaço e o que fazer se falhar | [anexos.md](anexos.md) | Já existe |
| WhatsApp pela Evolution API: ligar, reconectar e o que fazer se cair | [evolution.md](evolution.md) | Já existe |
| WhatsApp oficial da plataforma (a equipe): a Meta, os segredos, ligar e o que fazer se falhar | [whatsapp-da-plataforma.md](whatsapp-da-plataforma.md) | Já existe |
| App do Google para a agenda: permissões, endereços de retorno, trecho da Política de Privacidade, roteiro do vídeo e textos da verificação | [google-agenda.md](google-agenda.md) | Já existe |
| Cofre das contas de IA: a chave mestra, como ligar e como trocar | [cofre.md](cofre.md) | Já existe |
| Rastreio e registros: achar um pedido pelo número, o que sai do servidor, painel e alertas | [rastreio.md](rastreio.md) | Já existe |
| Plano de incidente: vazamento, invasão, chave vazada, conta tomada e a troca de cada chave | [incidente.md](incidente.md) | Já existe |
| Revisão de segurança da Fase 1: a situação de cada item e os achados | [revisao-de-seguranca-fase-1.md](revisao-de-seguranca-fase-1.md) | Já existe |

## Regras que valem sempre

- A VPS02 é dividida com a Ratoeira, que roda direto no servidor (fora de container). Nunca derrubar, reiniciar ou mudar algo dela. O Caddy é recarregado (`systemctl reload caddy`), nunca reiniciado.
- A VPS nunca recebe código à mão: só baixa do GitHub o pacote pronto e aprovado.
- Mudanças de DNS só com aprovação escrita do Sandro.
- Segredos só no Infisical e, no servidor, em arquivos que só o root lê. Nunca em arquivo versionado.
