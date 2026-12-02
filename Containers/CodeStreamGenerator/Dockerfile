FROM alpine
RUN apk add --no-cache bash perl coreutils curl
RUN mkdir /QualitasCorpus
VOLUME /QualitasCorpus
WORKDIR /Scripts
COPY . .
# Make scripts runnable even if checked out on Windows (CRLF line endings / no exec bit)
RUN sed -i 's/\r$//' *.sh && chmod +x *.sh
ENTRYPOINT ["./generate-code-stream.sh"]
