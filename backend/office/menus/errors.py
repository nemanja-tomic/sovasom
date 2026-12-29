from office.errors import Conflict, Forbidden, Invalid, NotFound


class MenuMaintainerRequired(Forbidden):
    message = "Only menu maintainers can change menus."


class FavouritesPermissionRequired(Forbidden):
    message = "Only administrators and menu maintainers can change favourites."


class MenuItemNotFound(NotFound):
    message = "Menu item not found."


class MenuChanged(Conflict):
    message = "Menu changed. Refresh before reordering."


class FavouritesInvalid(Invalid):
    message = "Choose distinct, current menu items."


class CoffeeOutsideCoffeeShop(Invalid):
    message = "Coffee choices belong to the coffee shop."
