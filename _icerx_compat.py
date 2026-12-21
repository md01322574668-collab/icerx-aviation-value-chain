"""Keep historic root imports usable even in an uninstalled source checkout."""
from importlib.util import find_spec
from pathlib import Path
import sys
import warnings


def use_checkout_if_uninstalled():
    src = Path(__file__).parent / "services" / "data-api" / "src"
    if find_spec("icerx_data") is None and (src / "icerx_data").is_dir():
        sys.path.insert(0, str(src))


def warn_legacy_import(legacy: str, canonical: str) -> None:
    warnings.warn(
        f"{legacy} is a compatibility module; use {canonical}. "
        "Removal is planned for aviation-value-chain Python package 2.0.",
        DeprecationWarning,
        stacklevel=3,
    )
