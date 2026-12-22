FROM python:3.12-slim
WORKDIR /app
RUN groupadd --system --gid 10001 aviation && useradd --system --uid 10001 --gid 10001 aviation \
    && install -d -o 10001 -g 10001 /data/cache
COPY services/data-api/pyproject.toml services/data-api/LICENSE ./
COPY services/data-api/src ./src
RUN python -m pip install --no-cache-dir .
USER 10001:10001
EXPOSE 8000
CMD ["uvicorn","icerx_data.api.app:app","--host","0.0.0.0","--port","8000"]
