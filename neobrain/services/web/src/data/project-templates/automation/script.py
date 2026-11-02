"""Стартовый скрипт автоматизации.

Запуск:
    python script.py
"""

from pathlib import Path


def main() -> None:
    folder = Path(".")
    files = sorted(p.name for p in folder.iterdir() if p.is_file())
    print(f"Файлов в папке: {len(files)}")
    for name in files:
        print(f"- {name}")


if __name__ == "__main__":
    main()
