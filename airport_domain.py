"""Compatibility module for the moved icerx_data.domain.coverage implementation."""
from _icerx_compat import use_checkout_if_uninstalled

use_checkout_if_uninstalled()
from icerx_data.domain.coverage import *  # noqa: F401,F403,E402
