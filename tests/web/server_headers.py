"""Apply the project's path-specific Vercel headers in local browser tests."""
import json
import pathlib
import re
from urllib.parse import urlsplit

ROOT = pathlib.Path(__file__).resolve().parents[2]
RULES = json.loads((ROOT / 'vercel.json').read_text(encoding='utf-8-sig'))['headers']

def headers_for(url):
    headers = {}
    path = urlsplit(url).path
    for rule in RULES:
        if re.fullmatch(rule['source'], path):
            for header in rule['headers']:
                headers[header['key']] = header['value']
    return headers.items()
