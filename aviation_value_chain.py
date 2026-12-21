"""Compatibility module for the moved icerx_data.cli implementation."""
from _icerx_compat import use_checkout_if_uninstalled

use_checkout_if_uninstalled()
from icerx_data.cli import *  # noqa: F401,F403,E402

if __name__ == "__main__":
    main()  # noqa: F405
