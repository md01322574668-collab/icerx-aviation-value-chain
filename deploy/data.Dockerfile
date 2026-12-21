FROM python:3.12-slim
WORKDIR /app
RUN groupadd --system --gid 10001 aviation && useradd --system --uid 10001 --gid 10001 aviation \
    && install -d -o 10001 -g 10001 /data/cache
COPY pyproject.toml README.md LICENSE airport_api.py airport_domain.py airport_provider.py aviation_value_chain.py ./
RUN python -m pip install --no-cache-dir .
USER 10001:10001
EXPOSE 8000
CMD ["uvicorn","airport_api:app","--host","0.0.0.0","--port","8000"]
