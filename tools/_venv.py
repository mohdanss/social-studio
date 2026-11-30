"""Shared by the video tools: run under the Python that has their packages.

The default `python3` on this machine can be too new for some wheels (faster-whisper's `av`), so the heavy tools
re-run themselves under ~/.local/whisper-venv (Python 3.11) when a package is missing. One-time setup:

  /usr/local/bin/python3.11 -m venv ~/.local/whisper-venv
  ~/.local/whisper-venv/bin/pip install faster-whisper pillow playwright

Override the interpreter with SOCIAL_WHISPER_PYTHON.
"""
import importlib, os, sys
from pathlib import Path

VENV_PY = Path(os.environ.get("SOCIAL_WHISPER_PYTHON") or Path.home() / ".local/whisper-venv/bin/python")
SETUP = ("  /usr/local/bin/python3.11 -m venv ~/.local/whisper-venv\n"
         "  ~/.local/whisper-venv/bin/pip install faster-whisper pillow playwright\n"
         "or point SOCIAL_WHISPER_PYTHON at a Python that has them.")


def ensure(*modules):
    """Import every module, or re-run this script under the venv Python. Exits with setup help if that cannot work."""
    try:
        for m in modules:
            importlib.import_module(m)
        return
    except ImportError as e:
        missing = e.name or str(e)
    # Compare venv prefixes, not resolved executables: every venv's python symlinks to the same base interpreter, so another
    # venv (e.g. one left activated in the shell that started the server) would otherwise look like this one.
    in_venv = Path(sys.prefix).resolve() == VENV_PY.parent.parent.resolve() or Path(sys.executable).absolute() == VENV_PY.absolute()
    if VENV_PY.exists() and not in_venv and not os.environ.get("_SOCIAL_REEXEC"):
        os.environ["_SOCIAL_REEXEC"] = "1"
        os.execv(str(VENV_PY), [str(VENV_PY), *sys.argv])
    sys.exit(f"Python package {missing!r} is not installed. One-time setup:\n{SETUP}")
