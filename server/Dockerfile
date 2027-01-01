FROM node:24-alpine
WORKDIR /app
COPY package.json rules.mjs server.mjs ./
RUN mkdir /data && chown node:node /data
USER node
ENV DATA=/data ALARMS_HOST=0.0.0.0
VOLUME /data
EXPOSE 8787
CMD ["node", "server.mjs"]
