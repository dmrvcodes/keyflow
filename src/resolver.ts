import Resolver from '@forge/resolver';

const resolver = new Resolver();

resolver.define('context', ({ context }) => context);

export const handler = resolver.getDefinitions();
