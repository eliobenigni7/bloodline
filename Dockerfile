# Bloodline in a container, for one integration in /data:
#
#   docker build -t bloodline .
#   docker run -d --name shop-to-warehouse --restart unless-stopped --stop-timeout 90 --network host \
#     --user "$(id -u):$(id -g)" -v "$PWD/shop-to-warehouse:/data" bloodline
#
# It listens on 127.0.0.1 only, in the container too. So it has to share the network of the app that sends to it: that of the computer
# with `--network host`, or that of the app's own container with `--network container:NAME`.
FROM ubuntu:24.04 AS build
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates clang curl git libc6-dev lld
# The installer checks the archive against the release's own checksums.
RUN curl -fsSL --retry 3 -o /tmp/install.sh https://raw.githubusercontent.com/anomalyco/blood/v0.0.25/tools/install/install.sh && sh /tmp/install.sh --version 0.0.25
WORKDIR /src
COPY . .
RUN PATH="/root/.blood/bin:$PATH" && blood pkg fetch && blood build bloodline.main

FROM ubuntu:24.04
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=build /src/bloodline /usr/local/bin/bloodline
USER 1000
VOLUME /data
# Alive, not able to deliver: starting it again wouldn't bring the destination back.
HEALTHCHECK --interval=30s --timeout=10s CMD ["bloodline", "health", "/data"]
ENTRYPOINT ["bloodline"]
CMD ["run", "/data"]
