const { Coupon, Enrolment } = require('./db');
const { fail, str, round2 } = require('./util');
// Works out the price of a pass or plan after a coupon. Throws a readable message when the code cannot be used.
async function priceWith(code, kind, price, userId) {
  const c = str(code, 30).toUpperCase();
  if (!c) return { price, discount: 0, coupon: '' };
  const now = new Date(), x = await Coupon.findOne({ code: c, active: true }).lean();
  if (!x || (x.startsAt && x.startsAt > now) || (x.endsAt && x.endsAt < now)) fail(400, 'This coupon code is not valid or has ended.');
  if (x.appliesTo !== 'all' && x.appliesTo !== kind) fail(400, `This coupon works only on ${x.appliesTo === 'pass' ? 'passes' : 'test series plans'}.`);
  const live = { coupon: c, status: { $ne: 'rejected' } };
  if (x.maxUses && (await Enrolment.countDocuments(live)) >= x.maxUses) fail(400, 'This coupon has been fully used.');
  if (x.perUser && (await Enrolment.countDocuments({ ...live, user: userId })) >= x.perUser) fail(400, 'You have already used this coupon.');
  let d = x.kind === 'percent' ? (price * x.value) / 100 : x.value;
  if (x.kind === 'percent' && x.maxDiscount) d = Math.min(d, x.maxDiscount);
  d = round2(Math.min(price, Math.round(d))); // whole rupees
  return { price: round2(price - d), discount: d, coupon: c };
}
module.exports = { priceWith };
