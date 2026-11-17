FROM node:24-bookworm-slim
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 git ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /workspace \
    && chown node:node /workspace
USER node
WORKDIR /workspace
ENV PYTHONDONTWRITEBYTECODE=1
CMD ["python3", "--version"]
