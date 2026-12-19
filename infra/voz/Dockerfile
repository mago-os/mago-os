# O serviço voz (M12-14, decisão 0132): a voz grátis das respostas em áudio, com o Piper (GPL-3.0), num container à
# parte que só conversa por HTTP com a API, na rede interna. As vozes vêm dentro da imagem (a VPS não baixa nada) e são
# só as de licença comercial: pt_BR-faber-medium (CC0) e en_US-libritts_r-medium (CC BY 4.0, crédito na página Sobre).
# A imagem é marcada pelo conteúdo desta pasta (publicacao.yml) e só é montada de novo quando ela muda.
FROM mirror.gcr.io/library/python:3.12-slim

ARG PIPER_VERSAO=1.9.2

# O commit das vozes no repositório rhasspy/piper-voices (versão fixa: o arquivo baixado é sempre o mesmo).
ARG VOZES_COMMIT=c6f97394e50f7b497d4c739188a49a0f1b532767

RUN pip install --no-cache-dir "piper-tts[http]==${PIPER_VERSAO}" \
 && useradd --system --uid 10001 --home /voz voz \
 && mkdir -p /voz/vozes

ADD --chown=voz:voz https://huggingface.co/rhasspy/piper-voices/resolve/${VOZES_COMMIT}/pt/pt_BR/faber/medium/pt_BR-faber-medium.onnx /voz/vozes/
ADD --chown=voz:voz https://huggingface.co/rhasspy/piper-voices/resolve/${VOZES_COMMIT}/pt/pt_BR/faber/medium/pt_BR-faber-medium.onnx.json /voz/vozes/
ADD --chown=voz:voz https://huggingface.co/rhasspy/piper-voices/resolve/${VOZES_COMMIT}/en/en_US/libritts_r/medium/en_US-libritts_r-medium.onnx /voz/vozes/
ADD --chown=voz:voz https://huggingface.co/rhasspy/piper-voices/resolve/${VOZES_COMMIT}/en/en_US/libritts_r/medium/en_US-libritts_r-medium.onnx.json /voz/vozes/

LABEL org.opencontainers.image.source="https://github.com/mago-os/mago-os" \
      org.opencontainers.image.description="Mago OS: a voz grátis das respostas em áudio (Piper, GPL-3.0)" \
      org.opencontainers.image.licenses="GPL-3.0-or-later"

USER voz
WORKDIR /voz
EXPOSE 5000
# A voz padrão é a em português; a API escolhe a do idioma em cada pedido.
CMD ["python", "-m", "piper.http_server", "--host", "0.0.0.0", "--port", "5000", "--data-dir", "/voz/vozes", "-m", "pt_BR-faber-medium"]
