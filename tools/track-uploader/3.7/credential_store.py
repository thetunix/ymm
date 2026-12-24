"""Per-user Windows Generic Credentials (Credential Manager). No file fallback."""
import os, re, threading

TARGETS = {'github': 'YMM.TrackUploader.GitHub.v1', 'yandex': 'YMM.TrackUploader.YandexMusic.v1'}
TOKEN_RE = re.compile(r'[A-Za-z0-9._~+\-/=]{10,2048}', re.ASCII)


def valid_token(token):
    return isinstance(token, str) and TOKEN_RE.fullmatch(token) is not None


class CredentialUnavailable(RuntimeError):
    pass


class WindowsCredentialStore:
    """Windows protects Generic credentials in the current user's vault.
    Local-machine persistence is for the same Windows user, not roaming.
    Never use a machine-wide vault, disk text file, or browser storage fallback.
    """
    supported = os.name == 'nt'
    def __init__(self):
        self.lock = threading.RLock()
        if not self.supported:
            return
        import ctypes as c
        from ctypes import wintypes as w
        self.c = c
        class Credential(c.Structure):
            _fields_ = [('Flags', w.DWORD), ('Type', w.DWORD), ('TargetName', w.LPWSTR),
                        ('Comment', w.LPWSTR), ('LastWritten', w.FILETIME),
                        ('CredentialBlobSize', w.DWORD), ('CredentialBlob', c.POINTER(c.c_ubyte)),
                        ('Persist', w.DWORD), ('AttributeCount', w.DWORD),
                        ('Attributes', c.c_void_p), ('TargetAlias', w.LPWSTR), ('UserName', w.LPWSTR)]
        try:
            api = c.WinDLL('Advapi32.dll', use_last_error=True)
            self.write_api = api.CredWriteW
            self.write_api.argtypes = [c.POINTER(Credential), w.DWORD]
            self.write_api.restype = w.BOOL
            self.read_api = api.CredReadW
            self.read_api.argtypes = [w.LPCWSTR, w.DWORD, w.DWORD, c.POINTER(c.POINTER(Credential))]
            self.read_api.restype = w.BOOL
            self.delete_api = api.CredDeleteW
            self.delete_api.argtypes = [w.LPCWSTR, w.DWORD, w.DWORD]
            self.delete_api.restype = w.BOOL
            self.free_api = api.CredFree
            self.free_api.argtypes = [c.c_void_p]
            self.free_api.restype = None
            self.credential = Credential
        except (OSError, AttributeError):
            self.supported = False
    def _target(self, service):
        if not self.supported:
            raise CredentialUnavailable('Защищённое хранилище Windows недоступно.')
        if service not in TARGETS:
            raise ValueError('Неизвестный тип токена.')
        return TARGETS[service]
    def read(self, service):
        target = self._target(service)
        c = self.c
        with self.lock:
            result = c.POINTER(self.credential)()
            if not self.read_api(target, 1, 0, c.byref(result)):
                if c.get_last_error() == 1168:  # ERROR_NOT_FOUND
                    return ''
                raise CredentialUnavailable('Не удалось прочитать защищённое хранилище Windows.')
            try:
                item = result.contents
                if not 0 < item.CredentialBlobSize <= 2048 or not item.CredentialBlob:
                    return ''
                token = c.string_at(item.CredentialBlob, item.CredentialBlobSize).decode('ascii', errors='strict')
                return token if valid_token(token) else ''
            except (UnicodeError, ValueError):
                return ''
            finally:
                self.free_api(c.cast(result, c.c_void_p))
    def save(self, service, token):
        target = self._target(service)
        if not valid_token(token):
            raise ValueError('Проверь формат и длину токена.')
        c = self.c
        data = token.encode('ascii')
        blob = (c.c_ubyte * len(data)).from_buffer_copy(data)
        item = self.credential()
        item.Type = 1  # CRED_TYPE_GENERIC
        item.TargetName = target
        item.CredentialBlobSize = len(data)
        item.CredentialBlob = c.cast(blob, c.POINTER(c.c_ubyte))
        item.Persist = 2  # CRED_PERSIST_LOCAL_MACHINE (this user's non-roaming set)
        item.UserName = 'YMM Track Uploader'
        try:
            with self.lock:
                if not self.write_api(c.byref(item), 0):
                    raise CredentialUnavailable('Не удалось сохранить токен в защищённом хранилище Windows.')
        finally:
            c.memset(c.addressof(blob), 0, len(data))
    def forget(self, service):
        target = self._target(service)
        with self.lock:
            if not self.delete_api(target, 1, 0) and self.c.get_last_error() != 1168:
                raise CredentialUnavailable('Не удалось удалить токен из защищённого хранилища Windows.')
