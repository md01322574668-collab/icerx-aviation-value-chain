"""Compatibility module for the moved icerx_data.domain.coverage implementation."""
from _icerx_compat import use_checkout_if_uninstalled, warn_legacy_import

warn_legacy_import("airport_domain", "icerx_data.domain.coverage")
use_checkout_if_uninstalled()
from icerx_data.domain.coverage import *  # noqa: F401,F403,E402
