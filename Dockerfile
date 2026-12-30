FROM node:22-bookworm-slim AS downloads

ARG AWS_CLI_VERSION=2.39.3
ARG GH_VERSION=2.108.0

RUN apt-get update \
  && apt-get install --yes --no-install-recommends ca-certificates curl gnupg unzip

WORKDIR /downloads

COPY docker/aws-cli-public-key.asc .
RUN aws_archive="https://awscli.amazonaws.com/awscli-exe-linux-$(uname -m)-${AWS_CLI_VERSION}.zip" \
  && curl --fail --silent --show-error --location --output aws.zip "${aws_archive}" \
  && curl --fail --silent --show-error --location --output aws.zip.sig "${aws_archive}.sig" \
  && gpg --batch --import aws-cli-public-key.asc \
  && gpg --batch --verify aws.zip.sig aws.zip \
  && unzip -q aws.zip \
  && ./aws/install --install-dir /usr/local/aws-cli --bin-dir /usr/local/bin \
  && rm -rf /usr/local/aws-cli/v2/*/dist/awscli/examples

RUN gh_archive="gh_${GH_VERSION}_linux_$(dpkg --print-architecture).tar.gz" \
  && gh_release="https://github.com/cli/cli/releases/download/v${GH_VERSION}" \
  && curl --fail --silent --show-error --location --remote-name "${gh_release}/${gh_archive}" \
  && curl --fail --silent --show-error --location "${gh_release}/gh_${GH_VERSION}_checksums.txt" \
    | sha256sum --check --ignore-missing \
  && tar --extract --file "${gh_archive}" --strip-components 1 \
  && install bin/gh /usr/local/bin/gh

COPY . /package
RUN npm pack /package --silent && mv ptah-*.tgz ptah.tgz

FROM ghcr.io/astral-sh/uv:0.14.0 AS uv

FROM node:22-bookworm-slim

LABEL org.opencontainers.image.source="https://github.com/gregunderwood/ptah" \
  org.opencontainers.image.description="ptah's tools, with everything they call" \
  org.opencontainers.image.licenses="BUSL-1.1"

RUN apt-get update \
  && apt-get install --yes --no-install-recommends \
    ca-certificates \
    chromium \
    curl \
    ffmpeg \
    fontconfig \
    fonts-dejavu-core \
    fonts-inter \
    fonts-jetbrains-mono \
    fonts-liberation \
    fonts-noto-cjk \
    fonts-noto-color-emoji \
    fonts-noto-core \
    git \
    iproute2 \
    less \
    libnss-extrausers \
    openssh-client \
    procps \
    util-linux \
  && rm -rf /var/lib/apt/lists/*

COPY --from=downloads /usr/local/aws-cli /usr/local/aws-cli
COPY --from=downloads /usr/local/bin/gh /usr/local/bin/gh
COPY --from=uv /uv /uvx /usr/local/bin/
RUN ln -s /usr/local/aws-cli/v2/current/bin/aws /usr/local/bin/aws

COPY docker/gitconfig /etc/gitconfig
COPY docker/chrome.sh /opt/google/chrome/chrome
RUN ln -s /opt/google/chrome/chrome /usr/local/bin/google-chrome

COPY --from=downloads /downloads/ptah.tgz /tmp/ptah.tgz
RUN npm install --global /tmp/ptah.tgz && rm -rf /tmp/ptah.tgz /root/.npm

COPY docker/launcher.sh /ptah/launcher
COPY docker/enter-container.sh /ptah/enter-container

# A new volume mounted here copies this folder's mode, so whichever user runs the container can write its home.
RUN mkdir --mode 1777 /ptah/home

# The calling user's id is known only when a container starts, so the entrypoint adds it to this second list of users, and the image's own user must not hold it.
RUN userdel --remove node \
  && sed --in-place 's/^passwd:.*/passwd: files extrausers/' /etc/nsswitch.conf \
  && install --mode 666 /dev/null /var/lib/extrausers/passwd

ENV HOME=/ptah/home LANG=C.UTF-8

ENTRYPOINT ["/ptah/enter-container"]
CMD ["ptah"]
