"""Compatibility module for the moved icerx_data.api.app implementation."""
from _icerx_compat import use_checkout_if_uninstalled, warn_legacy_import

warn_legacy_import("airport_api", "icerx_data.api.app")
use_checkout_if_uninstalled()
from icerx_data.api.app import *  # noqa: F401,F403,E402
