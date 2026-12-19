#!/usr/bin/env bash
# Publica no teste a versão mais nova do Mago OS (M0-10), sem tirar a antiga do ar antes da nova estar saudável.
#
#   publicar.sh            confere se há versão nova em ghcr.io/mago-os/mago-os:teste e publica (o normal)
#   publicar.sh voltar     volta para a versão anterior
#   publicar.sh forcar     publica de novo a versão de :teste, mesmo que já seja a atual
#
# Chamado pela campainha do GitHub (mago-os-publicar.path) e, como reserva, a cada minuto (mago-os-publicar.timer).
# Passos: baixa a imagem, roda as migrações, liga a versão nova ao lado da antiga, confere a saúde, troca o
# Caddy, confere de novo pelo endereço público e só então desliga a antiga. Se algo falhar, a antiga continua.
set -euo pipefail
# Ambiente (M6-05): o teste usa os padrões; a produção tem ambiente.conf na pasta dela (/opt/mago-os-producao).
BASE=$(cd "$(dirname "$(readlink -f "$0")")/.." && pwd)
# shellcheck disable=SC1091
[ -f "$BASE/ambiente.conf" ] && . "$BASE/ambiente.conf"
PROJETO=${PROJETO:-mago-os}

IMAGEM=ghcr.io/mago-os/mago-os
TAG=${TAG:-teste}
DOMINIO=${DOMINIO:-teste.osmago.com}
PORTA_AZUL=${PORTA_AZUL:-3101}
PORTA_VERDE=${PORTA_VERDE:-3102}
ESTADO=$BASE/estado
TELAS=${TELAS:-/srv/mago-os/telas}
CADDY=${CADDY:-/etc/caddy/mago-os.caddy}
REDE_BANCO=${PROJETO}_mago_db
REDE_BORDA=${PROJETO}-borda
# Busca por significado (M12-02, decisão 0121): o serviço vetores, só nesta rede interna, com o nome "vetores".
REDE_VETORES=${PROJETO}-vetores
# A voz grátis das respostas em áudio (M12-14, decisão 0132): o serviço voz, só nesta rede interna, com o nome "voz".
REDE_VOZ=${PROJETO}-voz
# Produção: backup antes de publicar; enquanto não há DNS, o Caddy usa certificado próprio (curl -k na conferência).
BACKUP_ANTES_DE_PUBLICAR=${BACKUP_ANTES_DE_PUBLICAR:-0}
CURL_EXTRA=${CURL_EXTRA:-}
MODO=${1:-auto}
# Cada ambiente entra no ghcr.io com o próprio token (segredos.sh grava em $BASE/.docker).
export DOCKER_CONFIG=$BASE/.docker

log() { echo "$(date -u +%FT%TZ) $*"; }
mkdir -p "$ESTADO" "$TELAS"
exec 9>"/run/lock/$PROJETO-publicar.lock"
flock -n 9 || { log "Outra publicação em andamento; saindo."; exit 0; }

atual=$(cat "$ESTADO/atual" 2>/dev/null || true)
if [ "$MODO" = voltar ]; then
  alvo=$(cat "$ESTADO/anterior" 2>/dev/null || true)
  [ -n "$alvo" ] || { log "Não há versão anterior para voltar."; exit 1; }
else
  docker pull -q "$IMAGEM:$TAG" >/dev/null
  alvo=$(docker image inspect "$IMAGEM:$TAG" --format '{{index .RepoDigests 0}}')
fi
if [ "$alvo" = "$atual" ] && [ "$MODO" = auto ]; then exit 0; fi

versao=$(docker image inspect "$alvo" --format '{{index .Config.Labels "org.opencontainers.image.revision"}}')
log "Publicando a versão ${versao:0:7} ($MODO)."

# 0. Produção: backup (incremental) antes de mudar o banco (na primeira publicação, ainda não há o que guardar).
if [ "$BACKUP_ANTES_DE_PUBLICAR" = 1 ] && [ -n "$atual" ]; then
  "$BASE/bin/backup.sh" antes-de-publicar || { log "FALHOU: o backup antes de publicar não deu certo. Nada mudou."; exit 1; }
fi

# 1. Migrações, com o papel dono das tabelas. Se falharem, nada muda.
docker run --rm --network "$REDE_BANCO" --env-file "$BASE/api.env" "$alvo" node src/migrar.ts subir

# 2. Senhas dos papéis da API e do login iguais às do Infisical (as migrações criam os papéis sem senha).
for par in mago_app:MAGO_DB_SENHA_APP mago_acesso:MAGO_DB_SENHA_ACESSO; do
  papel=${par%%:*}; chave=${par#*:}
  senha=$(grep "^$chave=" "$BASE/api.env" | cut -d= -f2-)
  [[ "$senha" =~ ^[A-Za-z0-9]+$ ]] || { log "$chave precisa ser só letras e números."; exit 1; }
  printf "ALTER ROLE %s PASSWORD '%s';\n" "$papel" "$senha" | docker exec -i "$PROJETO-db-1" psql -U mago -d mago -q -v ON_ERROR_STOP=1 >/dev/null
done

# 3. Liga a versão nova ao lado da antiga (teste: azul na porta 3101, verde na 3102; produção: 3201 e 3202).
cor_atual=$(cat "$ESTADO/cor" 2>/dev/null || echo verde)
if [ "$cor_atual" = azul ]; then cor=verde; porta=$PORTA_VERDE; else cor=azul; porta=$PORTA_AZUL; fi
docker network inspect "$REDE_BORDA" >/dev/null 2>&1 || docker network create "$REDE_BORDA" >/dev/null
docker network inspect "$REDE_VETORES" >/dev/null 2>&1 || docker network create --internal "$REDE_VETORES" >/dev/null
docker network inspect "$REDE_VOZ" >/dev/null 2>&1 || docker network create --internal "$REDE_VOZ" >/dev/null
# O serviço voz (M12-14): um só por ambiente, trocado quando a versão nova pede outra imagem. A imagem não muda a cada
# versão (só quando infra/voz muda). Sem ele no ar, as respostas saem por escrito: por isso não segura a publicação.
voz_imagem=$(docker image inspect "$alvo" --format '{{index .Config.Labels "mago.voz.imagem"}}' 2>/dev/null || true)
if [ -n "$voz_imagem" ] && [ "$(docker inspect "$PROJETO-voz" --format '{{.Config.Image}}' 2>/dev/null)" != "$voz_imagem" ]; then
  if docker pull -q "$voz_imagem" >/dev/null 2>&1; then
    docker rm -f "$PROJETO-voz" >/dev/null 2>&1 || true
    docker run -d --name "$PROJETO-voz" --restart unless-stopped --network "$REDE_VOZ" --network-alias voz \
      --memory 768m --cpus 0.5 --log-opt max-size=10m --log-opt max-file=3 "$voz_imagem" >/dev/null \
      || log "Aviso: o serviço voz não subiu; as respostas saem por escrito."
  else
    log "Aviso: não deu para baixar a imagem da voz ($voz_imagem); as respostas saem por escrito."
  fi
fi
# O serviço vetores da mesma versão (M12-02), ao lado do antigo: os dois respondem por "vetores" até a troca. Sem ele no
# ar, a API busca só pelas palavras; por isso ele não segura a publicação.
docker rm -f "$PROJETO-vetores-$cor" >/dev/null 2>&1 || true
docker run -d --name "$PROJETO-vetores-$cor" --restart unless-stopped \
  --network "$REDE_VETORES" --network-alias vetores \
  --memory 768m --cpus 0.5 --log-opt max-size=10m --log-opt max-file=3 "$alvo" node src/vetores/servidor.ts >/dev/null
docker rm -f "$PROJETO-api-$cor" >/dev/null 2>&1 || true
docker run -d --name "$PROJETO-api-$cor" --restart unless-stopped \
  --network "$REDE_BORDA" -p "127.0.0.1:$porta:3000" --env-file "$BASE/api.env" \
  -e MAGO_VETORES_URL=http://vetores:3100 -e MAGO_VOZ_URL=http://voz:5000 \
  --memory 768m --cpus 1 --log-opt max-size=10m --log-opt max-file=3 "$alvo" >/dev/null
docker network connect "$REDE_BANCO" "$PROJETO-api-$cor"
docker network connect "$REDE_VETORES" "$PROJETO-api-$cor"
docker network connect "$REDE_VOZ" "$PROJETO-api-$cor"
# Antivírus dos anexos (M3-08), quando o container existir.
if docker network inspect "${PROJETO}_mago_antivirus" >/dev/null 2>&1; then
  docker network connect "${PROJETO}_mago_antivirus" "$PROJETO-api-$cor"
fi
# WhatsApp pela Evolution API (M8-02), quando o container existir: a API entra na rede com o nome "mago-nucleo", que é o
# endereço dos avisos da Evolution (MAGO_EVOLUTION_URL_DOS_AVISOS).
if docker network inspect "${PROJETO}_mago_evolution" >/dev/null 2>&1; then
  docker network connect --alias mago-nucleo "${PROJETO}_mago_evolution" "$PROJETO-api-$cor"
fi

desistir() {
  log "FALHOU: $1. A versão anterior continua no ar."
  docker logs --tail 30 "$PROJETO-api-$cor" 2>&1 | sed 's/^/  api> /' || true
  docker rm -f "$PROJETO-api-$cor" "$PROJETO-vetores-$cor" >/dev/null 2>&1 || true
  exit 1
}

# 4. Saúde da versão nova, direto no container (até 60 segundos).
saudavel=""
for _ in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:$porta/saude" 2>/dev/null | grep -q "\"versao\":\"$versao\""; then saudavel=1; break; fi
  sleep 2
done
[ -n "$saudavel" ] || desistir "a versão nova não ficou saudável em 60 segundos"

# 5. Tela da versão nova, servida pelo Caddy.
rm -rf "$TELAS/$versao.tmp"
docker cp "$PROJETO-api-$cor:/app/telas" "$TELAS/$versao.tmp"
rm -rf "$TELAS/$versao" && mv "$TELAS/$versao.tmp" "$TELAS/$versao"
chmod -R a+rX "$TELAS/$versao"

# 6. Troca o Caddy (recarrega, sem reiniciar: a Ratoeira não sente). Se o Caddy recusar, volta o arquivo antigo.
# Na primeira publicação do ambiente, o arquivo ainda não existe (o "antes" fica vazio).
if [ -f "$CADDY" ]; then cp "$CADDY" "$CADDY.antes"; else : > "$CADDY.antes"; fi
sed -e "s|{{PORTA_API}}|$porta|g" -e "s|{{PASTA_TELA}}|$TELAS/$versao|g" "$BASE/caddy/$PROJETO.caddy.modelo" > "$CADDY"
if ! caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1; then
  cp "$CADDY.antes" "$CADDY"; desistir "o Caddy recusou a configuração nova"
fi
systemctl reload caddy

# 7. Confere pelo endereço público, passando pelo Caddy.
publico=""
for _ in $(seq 1 10); do
  # shellcheck disable=SC2086
  if curl -fsS $CURL_EXTRA --resolve "$DOMINIO:443:127.0.0.1" "https://$DOMINIO/api/saude" 2>/dev/null | grep -q "\"versao\":\"$versao\""; then publico=1; break; fi
  sleep 1
done
if [ -z "$publico" ]; then
  cp "$CADDY.antes" "$CADDY"; systemctl reload caddy; desistir "$DOMINIO não mostrou a versão nova"
fi

# 8. Desliga a antiga (depois de 10 segundos, para terminar os pedidos em andamento) e guarda o estado.
if docker inspect "$PROJETO-api-$cor_atual" >/dev/null 2>&1; then
  sleep 10; docker rm -f "$PROJETO-api-$cor_atual" >/dev/null 2>&1 || true
fi
docker rm -f "$PROJETO-vetores-$cor_atual" >/dev/null 2>&1 || true
# O serviço vetores novo: só avisa se não subiu (a busca segue pelas palavras até ele subir).
if ! docker exec "$PROJETO-vetores-$cor" node -e "fetch('http://127.0.0.1:3100/saude').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))" 2>/dev/null; then
  log "Aviso: o serviço vetores ainda não respondeu; a busca usa só as palavras até ele subir."
fi
if [ -n "$atual" ] && [ "$atual" != "$alvo" ]; then echo "$atual" > "$ESTADO/anterior"; fi
echo "$alvo" > "$ESTADO/atual"; echo "$cor" > "$ESTADO/cor"; echo "$versao" > "$ESTADO/versao"
echo "$(date -u +%FT%TZ) $versao $MODO" >> "$ESTADO/historico"

# 9. Limpeza: guarda as 3 últimas telas e imagens. O teste e a produção dividem o Docker: nunca apaga a imagem atual
# nem a anterior de nenhum dos dois (é a que o "voltar" usa).
ls -1t "$TELAS" | tail -n +4 | while read -r velha; do rm -rf "${TELAS:?}/$velha"; done
protegidas=$(cat /opt/mago-os*/estado/atual /opt/mago-os*/estado/anterior 2>/dev/null |
  xargs -r -n1 docker image inspect --format '{{.Id}}' 2>/dev/null || true)
docker images "$IMAGEM" --format '{{.ID}}' | awk '!v[$0]++' | tail -n +4 | while read -r id; do
  completo=$(docker image inspect --format '{{.Id}}' "$id" 2>/dev/null || true)
  grep -qx "$completo" <<< "$protegidas" || docker rmi "$id" >/dev/null 2>&1 || true
done
# Cada publicação baixa a mesma etiqueta de novo, e a imagem anterior fica sem nome (não aparece na lista acima).
# Em 08/12/2026, 152 delas (64 GB) encheram o disco da VPS02 e derrubaram o teste e a produção. Apaga as sem nome
# que não são a atual nem a anterior de nenhum ambiente (o Docker recusa apagar a que um container usa).
docker images --filter dangling=true --format '{{.ID}}' | awk '!v[$0]++' | while read -r id; do
  completo=$(docker image inspect --format '{{.Id}}' "$id" 2>/dev/null || true)
  grep -qx "$completo" <<< "$protegidas" || docker rmi "$id" >/dev/null 2>&1 || true
done
log "Pronto: $DOMINIO está na versão ${versao:0:7} (cor $cor)."
