"""Стартовый API на Python.

Запуск локально:
    pip install -r requirements.txt
    uvicorn main:app --reload
"""

from fastapi import FastAPI

app = FastAPI(title="NeoBrain API")


@app.get("/health")
def health():
    return {"ok": True}


@app.get("/")
def root():
    return {"message": "API работает"}
