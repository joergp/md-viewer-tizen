/* A color scheme and light/dark are two independent settings; every scheme has both variants.
   The build turns schemes.json into CSS variables, diagrams need the values here. */
import schemes from '../schemes.json';

export const SCHEMES = Object.keys(schemes);
export const lookOf = ({ scheme, theme }) => scheme + ' ' + theme;
export function colorsOf(look) {
  const [scheme, theme] = look.split(' ');
  return Object.assign({ dark: theme === 'dark' }, schemes[scheme][theme]);
}
