FROM node:22-bookworm-slim

WORKDIR /app

# Instalar OpenSSL requerido para firma CMS de ARCA/AFIP (WSAA) y crear usuario sin privilegios root
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/* \
    && groupadd -r siberica && useradd -r -g siberica -u 1001 -m -d /home/siberica siberica

# Instalar dependencias respetando package-lock.json si existe
COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci; else npm install --no-audit --no-fund; fi

# Copiar el proyecto
COPY . .

# Construir el frontend (mapas 100% gratuitos con OpenStreetMap + Leaflet, sin claves externas)
RUN npm run build && chown -R siberica:siberica /app /home/siberica

# Configuración de producción (Dockhosting/PaaS inyecta PORT dinámicamente; fallback 3000)
ENV NODE_ENV=production
ENV PORT=3000
ENV HOME=/home/siberica

EXPOSE 3000

USER siberica

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

# Al iniciar server.ts ejecuta migraciones automáticas vía siberica_migration y atiende consultas vía siberica_app
CMD ["npx", "tsx", "server.ts"]
