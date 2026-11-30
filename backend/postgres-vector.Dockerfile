ARG POSTGRES_BASE_IMAGE=postgres:16-alpine
FROM ${POSTGRES_BASE_IMAGE} AS build

RUN apk add --no-cache build-base curl \
    && curl -fsSL https://codeload.github.com/pgvector/pgvector/tar.gz/refs/tags/v0.8.6 -o /tmp/pgvector.tar.gz \
    && echo '10bf9938906e5d643bbc4a7eea104b6f57ba4898e5b76b20e60484ea1d5a7f8f  /tmp/pgvector.tar.gz' | sha256sum -c - \
    && tar -xzf /tmp/pgvector.tar.gz -C /tmp \
    && make -C /tmp/pgvector-0.8.6 OPTFLAGS='' with_llvm=no \
    && make -C /tmp/pgvector-0.8.6 with_llvm=no DESTDIR=/extension install

FROM ${POSTGRES_BASE_IMAGE}
COPY --from=build /extension/usr/local/ /usr/local/
