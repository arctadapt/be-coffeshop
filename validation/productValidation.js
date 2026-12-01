const { field, text, price, uuid, photo } = require('./masterDataValidation');
const addonTypes = ['size', 'topping', 'sugar', 'ice', 'extra', 'spice', 'coffee_bean', 'milk'];
const productFields = optional => [text('name', optional), price(optional), text('desc', true, 4000, 0), text('recipe', true, 4000, 0), uuid('category_id', optional), photo(!optional)];
const addonFields = optional => [text('name', optional), price(optional), field('type', optional).isIn(addonTypes)];
module.exports = {
  productCreateValidation: productFields(false),
  productUpdateValidation: productFields(true),
  productAddonCreateValidation: [...addonFields(false), uuid('product_id')],
  productAddonUpdateValidation: addonFields(true),
};
