FROM gcr.io/distroless/nodejs26-debian13:nonroot@sha256:1999add58ac3e8267655ac284abb7a518edd4bc39c2d41fa77beb50844421661
WORKDIR /app
COPY package.json main.ts touch.ts cells.ts kube.ts page.html page.js page.css ./
USER 65532:65532
CMD ["main.ts"]
