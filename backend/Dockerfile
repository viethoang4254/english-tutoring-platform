FROM eclipse-temurin:17-jdk-jammy AS build
WORKDIR /build
RUN apt-get update \
    && apt-get install -y --no-install-recommends curl unzip \
    && rm -rf /var/lib/apt/lists/*
COPY .mvn/ .mvn/
COPY mvnw pom.xml ./
COPY src/main/ src/main/
RUN bash ./mvnw -B -DskipTests package

FROM eclipse-temurin:17-jre-jammy
WORKDIR /app
COPY --from=build /build/target/english-learning-backend-0.0.1-SNAPSHOT.jar /app/app.jar
ENV JAVA_TOOL_OPTIONS="-Xms48m -Xmx192m -XX:+UseSerialGC -XX:ActiveProcessorCount=2 -XX:MaxMetaspaceSize=128m -XX:ReservedCodeCacheSize=48m -XX:MaxDirectMemorySize=32m -XX:+ExitOnOutOfMemoryError -Djava.awt.headless=true" \
    SERVER_FORWARD_HEADERS_STRATEGY=native \
    SPRING_DATASOURCE_HIKARI_MAXIMUMPOOLSIZE=4 \
    SPRING_DATASOURCE_HIKARI_MINIMUMIDLE=0 \
    SPRING_FLYWAY_ENABLED=false \
    SPRING_JPA_HIBERNATE_DDLAUTO=none \
    SPRING_SQL_INIT_MODE=never
# Render mounts runtime secret files for group 1000.
USER 10001:1000
EXPOSE 10000
ENTRYPOINT ["/bin/sh", "-c", "exec java -jar /app/app.jar --server.address=0.0.0.0 --server.port=\"${PORT:-10000}\""]
