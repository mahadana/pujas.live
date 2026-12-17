FROM caddy:2.11.9@sha256:ba5419d52b77fc3e52d78418342ed27f009d9d36dbae790d12a5dfbbde1b4ab7

COPY Caddyfile.sh /etc/caddy/Caddyfile.sh
COPY docker-entrypoint.sh /docker-entrypoint.sh
RUN chmod 0755 /etc/caddy/Caddyfile.sh /docker-entrypoint.sh

ENTRYPOINT ["/docker-entrypoint.sh"]
CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"]
