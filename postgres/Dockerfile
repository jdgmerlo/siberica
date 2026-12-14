FROM postgres:18

ENV POSTGRES_DB=siberica
ENV POSTGRES_USER=postgres

COPY init/01-init-roles.sh /docker-entrypoint-initdb.d/01-init-roles.sh
RUN chmod +x /docker-entrypoint-initdb.d/01-init-roles.sh

EXPOSE 5432
