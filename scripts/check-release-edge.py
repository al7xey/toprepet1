#!/usr/bin/env python3
"""Read-only public HTTP checks. No database, account, cookies, or provider keys."""
import argparse
import ipaddress
import json
import sys
from contextlib import closing
from http.client import HTTPException
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def origin(raw, local):
    try:
        parts = urlsplit(raw)
        host = parts.hostname
        port = parts.port
        if not host or parts.username is not None or parts.path not in ('', '/') or parts.query or parts.fragment:
            raise ValueError
        if any(c.isspace() or c in '\\?#' for c in raw):
            raise ValueError
        if local:
            if parts.scheme != 'http' or not ipaddress.ip_address(host).is_loopback:
                raise ValueError
        elif parts.scheme != 'https':
            raise ValueError
        # The Origin header is a serialized origin, without a trailing slash or default port.
        host = f'[{host}]' if ':' in host else host
        suffix = '' if port in (None, 80 if local else 443) else f':{port}'
        return f'{parts.scheme}://{host}{suffix}'
    except (ValueError, UnicodeError):
        raise ValueError('Expected bare HTTPS origins (HTTP loopback IPs only with --local).') from None


def inspect(opener, base, path, frontend):
    headers = {'Cache-Control': 'no-cache', 'Accept': 'text/html' if path == '/' else 'application/json'}
    if path != '/' and frontend != base:
        headers['Origin'] = frontend
    request = Request(base + path, headers=headers)
    try:
        try:
            response = opener.open(request, timeout=6)
        except HTTPError as exc:
            response = exc
        with closing(response):
            status = response.getcode()
            result = {'status': status, 'ok': False}
            if status != (401 if path == '/auth/me' else 200):
                return {**result, 'reason': 'unexpected_status'}
            expected_type = 'text/html' if path == '/' else 'application/json'
            if response.headers.get_content_type() != expected_type:
                return {**result, 'reason': 'unexpected_content_type'}
            if path != '/':
                # Reject proxy fallbacks and oversized/malformed replies; never print payloads.
                data = response.read(4097)
                if len(data) > 4096:
                    return {**result, 'reason': 'unexpected_body'}
                try:
                    value = json.loads(data)
                except (ValueError, UnicodeError):
                    value = None
                if not isinstance(value, dict) or not (
                    value.get('code') == 'unauthorized' if path == '/auth/me' else value.get('ok') is True
                ):
                    return {**result, 'reason': 'unexpected_body'}
                if frontend != base and path == '/auth/me':
                    if (response.headers.get_all('Access-Control-Allow-Origin') != [frontend]
                            or response.headers.get_all('Access-Control-Allow-Credentials') != ['true']):
                        return {**result, 'reason': 'browser_cors'}
            return {**result, 'ok': True}
    except (OSError, URLError, HTTPException, ValueError):
        return {'ok': False, 'reason': 'connection_or_tls'}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--frontend', required=True)
    parser.add_argument('--api', required=True)
    parser.add_argument('--local', action='store_true', help='Isolated HTTP fixtures on loopback IPs only')
    args = parser.parse_args()
    try:
        frontend, api = origin(args.frontend, args.local), origin(args.api, args.local)
    except ValueError as exc:
        parser.error(str(exc))
    opener = build_opener(NoRedirect)
    checks = {path: inspect(opener, frontend if path == '/' else api, path, frontend)
              for path in ('/', '/health', '/ready', '/auth/me')}
    print(json.dumps({'frontend': frontend, 'api': api, 'checks': checks}, sort_keys=True))
    return int(not all(item['ok'] for item in checks.values()))


if __name__ == '__main__':
    sys.exit(main())
