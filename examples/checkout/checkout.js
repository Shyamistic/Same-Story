const threshold = 50;

export function beforeDiscount(input) {
  return input.subtotal >= threshold ? 'free' : 'charge';
}

export function afterDiscount(input) {
  return input.subtotal - input.discount >= threshold ? 'free' : 'charge';
}

export function verifyCheckout(fixture, checkout) {
  if (fixture.schemaVersion !== 1 || !Array.isArray(fixture.cases) || !fixture.cases.length) {
    throw new Error('Provide a Same Story? checkout fixture.');
  }
  return fixture.cases.map(({ id, input, expected }) => {
    if (!Number.isSafeInteger(input?.subtotal) || !Number.isSafeInteger(input?.discount) ||
      input.subtotal < 0 || input.discount < 0 || input.discount > input.subtotal ||
      !['free', 'charge'].includes(expected)) throw new Error('This fixture does not use the checkout demo inputs.');
    const actual = checkout(input);
    return { id, expected, actual, pass: actual === expected };
  });
}
