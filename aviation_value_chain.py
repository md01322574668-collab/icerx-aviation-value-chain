"""Compatibility module for the moved icerx_data.cli implementation."""
from _icerx_compat import use_checkout_if_uninstalled, warn_legacy_import

warn_legacy_import("aviation_value_chain", "icerx_data.cli")
use_checkout_if_uninstalled()
from icerx_data.cli import *  # noqa: F401,F403,E402

if __name__ == "__main__":
    main()  # noqa: F405
