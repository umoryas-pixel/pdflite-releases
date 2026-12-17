/* Website settings. Change here, push, done. */
window.PL={
  API:'',   // address of the payment server (see worker/README.md). Empty: online checkout is hidden (F-04)
  PROVIDER:'paddle',                                  // shows the right payment badges; must match PROVIDER in worker/wrangler.toml
  PADDLE_TOKEN:'',                                    // Paddle client-side token (test_... in sandbox, live_... when live). Public by design.
  SELLER:'',                                          // your legal name as the seller (Paddle asks for it in the Terms)
  DOWNLOAD:'download/Rasm_x64-setup.exe',
  APP:'app/',                                         // phone / browser version
  WHATSAPP:'966552625524',
  PRICE:99,                                           // shown if the server cannot be reached; the server price is the real one
  CURRENCY:'SAR'
};
