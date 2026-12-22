'use strict';
const {fail}=require('./posSecurity');
const {multiply}=require('./cashierMoney');
// Addon quantity is stored per line, not per product. Ambiguous splits are rejected.
function splitLine(product,qty){
 if(!Number.isSafeInteger(qty)||qty<1||qty>product.qty)throw fail(422);
 if(qty===product.qty)return {removed:product,remaining:null};
 if(product.addons.some(a=>a.qty%product.qty!==0))throw fail(409);
 function part(n){return {...product,qty:n,subtotal:multiply(product.price,n),addons:product.addons.map(a=>{const q=a.qty/product.qty*n;return {...a,qty:q,subtotal:multiply(a.price,q)};})};}
 return {removed:part(qty),remaining:part(product.qty-qty)};
}
module.exports={splitLine};
