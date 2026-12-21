"""Compatibility module for the moved icerx_data.providers.ourairports implementation."""
from _icerx_compat import use_checkout_if_uninstalled

use_checkout_if_uninstalled()
from icerx_data.providers.ourairports import *  # noqa: F401,F403,E402
