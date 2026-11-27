/**
 * Връзката към картата на госта. С ключа на резервацията (миграция 021) тя показва Wi-Fi и кода само около престоя;
 * без ключ (стара резервация, незареден ред) пада към връзката за имота, която вече не показва тайни.
 */
export const guestLink = (origin, booking) =>
  booking?.guest_token ? `${origin}/guest/b/${booking.guest_token}` : `${origin}/guest/${booking?.property_id}`
