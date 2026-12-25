# Four small images around the two virtual machines. Every package comes from a dated archive,
# so the same build gives the same packages next month.
FROM debian:trixie-20261218-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979 AS base
ENV DEBIAN_FRONTEND=noninteractive LC_ALL=C.UTF-8
RUN rm -rf /etc/apt/sources.list /etc/apt/sources.list.d/*
COPY debian.sources /etc/apt/sources.list.d/debian.sources
COPY --chmod=0755 wait-for-walls /usr/local/bin/

# The walls. The only image that runs with NET_ADMIN, and only over its own network.
FROM base AS walls
RUN apt-get update \
 && apt-get install -y --no-install-recommends nftables=1.1.3-1 \
 && rm -rf /var/lib/apt/lists/*
COPY --chmod=0755 walls /usr/local/bin/
COPY guest.nft door.nft /etc/walls/
ENTRYPOINT ["/usr/local/bin/walls"]

# The virtual machine. QEMU comes from Debian's backports and its network library from Debian's
# testing archive, because Debian 13's own versions have known holes that a guest can reach.
FROM base AS vm
ARG VM_USER
ADD --checksum=sha256:14e17c8869e25a7f15c007f0c1cf307d5c83d22a0fad640ca0259f47199e0183 \
    https://snapshot.debian.org/archive/debian/20261224T203000Z/pool/main/libs/libslirp/libslirp0_4.9.8-1_amd64.deb \
    /tmp/libslirp0_4.9.8-1_amd64.deb
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      /tmp/libslirp0_4.9.8-1_amd64.deb \
      qemu-system-x86=1:11.1.4+ds-1~bpo13+2 \
      qemu-system-common=1:11.1.4+ds-1~bpo13+2 \
      qemu-system-data=1:11.1.4+ds-1~bpo13+2 \
      qemu-utils=1:11.1.4+ds-1~bpo13+2 \
      seabios=1.17.0-1~bpo13+1 \
      ovmf=2025.02-8+deb13u1 \
      socat=1.8.0.3-1+deb13u1 \
      genisoimage=9:1.1.11-4 \
 && rm -rf /var/lib/apt/lists/* /tmp/libslirp0_4.9.8-1_amd64.deb \
 && install -d -o "$VM_USER" -g "$VM_USER" -m 0700 /disk
COPY --chmod=0755 start /usr/local/bin/
USER ${VM_USER}:${VM_USER}
ENTRYPOINT ["/usr/local/bin/start"]

# The one entrance in front of both machines.
FROM base AS door
RUN apt-get update \
 && apt-get install -y --no-install-recommends haproxy=3.0.11-1+deb13u6 \
 && rm -rf /var/lib/apt/lists/*
COPY --chmod=0755 door /usr/local/bin/
COPY door.cfg /etc/haproxy/haproxy.cfg
COPY away.html /etc/haproxy/
USER 10003:10003
ENTRYPOINT ["/usr/local/bin/door"]

# Opens OpenBao's key with the security chip (TPM) of the computer.
FROM base AS key
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      tpm2-tools=5.7-1 libtss2-tcti-device0t64=4.1.3-1.2 age=1.2.1-1+b5 \
 && rm -rf /var/lib/apt/lists/* \
 && install -d -o 10002 -g 10002 -m 0700 /store
COPY --chmod=0755 key /usr/local/bin/
USER 10002:10002
ENTRYPOINT ["/usr/local/bin/key"]
