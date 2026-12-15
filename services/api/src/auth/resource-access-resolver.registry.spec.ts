import { ResourceAccessResolverRegistry } from './resource-access-resolver.registry.js';

describe('ResourceAccessResolverRegistry', () => {
  it('returns a registered resolver by its resource type', () => {
    const registry = new ResourceAccessResolverRegistry();
    const resolver = { resourceType: 'trip', resolve: async () => null };
    registry.register(resolver);
    expect(registry.get('trip')).toBe(resolver);
  });

  it('rejects missing or duplicate resolver registrations', () => {
    const registry = new ResourceAccessResolverRegistry();
    expect(() => registry.register({ resourceType: '', resolve: async () => null }))
      .toThrow('A resource access resolver must declare a resource type.');
    registry.register({ resourceType: 'trip', resolve: async () => null });
    expect(() => registry.register({ resourceType: 'trip', resolve: async () => null }))
      .toThrow('Only one resource access resolver may be registered for a resource type.');
  });
});
