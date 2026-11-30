import React, {
  useEffect,
  useRef,
  useState,
} from "react";
import ReactDOM from "react-dom/client";
import "./index.css";

const API =
  import.meta.env.VITE_API_URL ||
  "";

const SITE_MODE =
  import.meta.env.VITE_SITE_MODE ||
  "customer";

const SIZE_PRESETS = {
  clothing: ["S", "M", "L", "XL", "XXL"],
  pants: ["28", "30", "32", "34", "36", "38", "40", "42"],
  shoes: ["6", "7", "8", "9", "10", "11"],
  belt: ["30", "32", "34", "36", "38", "40"],
  oneSize: ["ONE SIZE"],
};

const DEFAULT_CATEGORIES = [
  "All",
  "Women",
  "Men",
  "Electronics",
  "Beauty",
  "Footwear",
  "Home",
  "Kitchen",
  "Accessories",
  "Kids",
  "Sports",
  "Bags",
  "Jewellery",
  "Watches",
];

function formatPrice(value) {
  return `₹${Number(value || 0).toLocaleString(
    "en-IN"
  )}`;
}

function getProductSizes(product) {
  return Array.isArray(product?.sizes)
    ? product.sizes.filter((entry) => String(entry?.size || "").trim())
    : [];
}

function getSizePrice(product, size) {
  const entry = getProductSizes(product).find(
    (item) => String(item.size).toUpperCase() === String(size || "").toUpperCase()
  );
  return entry?.price === null || entry?.price === undefined || entry?.price === ""
    ? Number(product?.price || 0)
    : Number(entry.price);
}

function getProductVariants(product) {
  if (!Array.isArray(product?.variants)) return [];
  return product.variants
    .map((group) => ({
      name: String(group?.name || "").trim(),
      options: Array.isArray(group?.options)
        ? group.options.map((option) => ({
            label: String(option?.label || "").trim(),
            price: option?.price === null || option?.price === undefined || option?.price === "" ? null : Number(option.price),
          })).filter((option) => option.label)
        : [],
    }))
    .filter((group) => group.name && group.options.length);
}

function getVariantPrice(product, selectedVariants = {}) {
  const groups = getProductVariants(product);
  if (!groups.length) return Number(product?.price || 0);
  let price = Number(product?.price || 0);
  groups.forEach((group) => {
    const selected = String(selectedVariants[group.name] || "");
    const index = group.options.findIndex((option) => option.label === selected);
    if (index < 0) return;
    const option = group.options[index];
    if (option.price !== null) {
      const firstPriced = group.options.find((entry) => entry.price !== null);
      if (firstPriced && index !== group.options.indexOf(firstPriced)) {
        price += Number(option.price) - Number(firstPriced.price);
      } else if (firstPriced) {
        price += Number(firstPriced.price) - Number(product?.price || 0);
      }
    }
  });
  return Math.max(0, price);
}

function getVariantSelectionKey(variants = {}) {
  return Object.entries(variants)
    .filter(([, value]) => String(value || "").trim())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, value]) => `${name}:${value}`)
    .join("|");
}

function buildUpiUri({ upiId, name, amount, orderId }) {
  const params = new URLSearchParams({
    pa: String(upiId || "").trim(),
    pn: String(name || "Meeshoo Store").trim(),
    am: Number(amount || 0).toFixed(2),
    cu: "INR",
    tr: String(orderId || `ORDER-${Date.now()}`),
  });
  return `upi://pay?${params.toString()}`;
}

function buildQrUrl(upiUri) {
  return `https://api.qrserver.com/v1/create-qr-code/?size=360x360&margin=12&data=${encodeURIComponent(upiUri)}`;
}

async function compressProductImage(file) {
  if (!file || !["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    throw new Error("Please select a JPG, PNG or WebP image.");
  }
  if (file.size > 12 * 1024 * 1024) {
    throw new Error("Image must be 12 MB or smaller.");
  }

  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Unable to read image."));
    reader.readAsDataURL(file);
  });

  const image = await new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Unable to open image."));
    img.src = dataUrl;
  });

  const maxSide = 1600;
  const sourceWidth = image.naturalWidth || image.width;
  const sourceHeight = image.naturalHeight || image.height;
  const scale = Math.min(1, maxSide / Math.max(sourceWidth, sourceHeight));
  const width = Math.max(1, Math.round(sourceWidth * scale));
  const height = Math.max(1, Math.round(sourceHeight * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Image processing is not supported by this browser.");

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(image, 0, 0, width, height);

  return canvas.toDataURL("image/jpeg", 0.82);
}

function openUpiApp(app, upiUri) {
  const packages = {
    gpay: "com.google.android.apps.nbu.paisa.user",
    phonepe: "com.phonepe.app",
    paytm: "net.one97.paytm",
  };
  const query = upiUri.split("?")[1] || "";
  if (app === "other") {
    window.location.href = upiUri;
    return;
  }
  const intent = `intent://pay?${query}#Intent;scheme=upi;package=${packages[app]};end`;
  try {
    window.location.href = intent;
    setTimeout(() => {
      if (document.visibilityState === "visible") window.location.href = upiUri;
    }, 1200);
  } catch {
    window.location.href = upiUri;
  }
}

async function apiFetch(
  path,
  options = {}
) {
  const response = await fetch(
    `${API}${path}`,
    {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...(localStorage.getItem("meeshoo_customer_token") ? { Authorization: `Bearer ${localStorage.getItem("meeshoo_customer_token")}` } : {}),
        ...(options.headers || {}),
      },
    }
  );

  const data =
    await response.json().catch(
      () => ({})
    );

  if (!response.ok) {
    throw new Error(
      data.message ||
        "Something went wrong."
    );
  }

  return data;
}

function getAdminToken() {
  return localStorage.getItem(
    "meeshoo_admin_token"
  );
}

function adminHeaders() {
  const token =
    getAdminToken();

  return token
    ? {
        Authorization: `Bearer ${token}`,
      }
    : {};
}

/* =====================================================
   CUSTOMER STORE
   ===================================================== */

function StoreApp() {
  const [products, setProducts] =
    useState([]);

  const [categories, setCategories] =
    useState(
      DEFAULT_CATEGORIES
    );

  const [loading, setLoading] =
    useState(true);

  const [error, setError] =
    useState("");

  const [search, setSearch] =
    useState("");

  const [category, setCategory] =
    useState("All");

  const [sort, setSort] =
    useState("popular");

  const [page, setPage] =
    useState(1);

  const [totalProducts, setTotalProducts] =
    useState(0);

  const [totalPages, setTotalPages] =
    useState(1);

  const [
    selectedProduct,
    setSelectedProduct,
  ] = useState(null);

  const [
    selectedImage,
    setSelectedImage,
  ] = useState(0);

  const [selectedSize, setSelectedSize] = useState("");
  const [selectedColor, setSelectedColor] = useState("");
  const [selectedVariants, setSelectedVariants] = useState({});
  const [suggestedProducts, setSuggestedProducts] = useState([]);

  const [cart, setCart] =
    useState([]);

  const [wishlist, setWishlist] =
    useState([]);
  const [wishlistOnly, setWishlistOnly] = useState(false);

  const [cartOpen, setCartOpen] =
    useState(false);

  const [loginOpen, setLoginOpen] =
    useState(false);

  const [
    checkoutOpen,
    setCheckoutOpen,
  ] = useState(false);

  const [giftCodeInput, setGiftCodeInput] = useState("");
  const [appliedGiftCode, setAppliedGiftCode] = useState(null);
  const [giftCodeLoading, setGiftCodeLoading] = useState(false);

  const [
    paymentOpen,
    setPaymentOpen,
  ] = useState(false);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authMode, setAuthMode] = useState("choice");
  const [registerProfile, setRegisterProfile] = useState({ name: "", phone: "", state: "", district: "", city: "", address: "", profile_photo: "" });
  const [profileForm, setProfileForm] = useState({ name: "", phone: "", state: "", district: "", city: "", address: "", profile_photo: "" });
  const [customerOrders, setCustomerOrders] = useState([]);
  const [accountTab, setAccountTab] = useState("profile");
  const [accountBusy, setAccountBusy] = useState(false);
  const selectedProductRequestRef = useRef(0);

  const [user, setUser] = useState(null);

  const [notice, setNotice] =
    useState("");

  const [address, setAddress] =
    useState({
      name: "",
      phone: "",
      line1: "",
      city: "",
      state: "",
      pincode: "",
    });

  const [orderInfo, setOrderInfo] =
    useState(null);

  const [paymentSettings, setPaymentSettings] =
    useState(null);

  const [utr, setUtr] =
    useState("");

  const [
    paymentScreenshot,
    setPaymentScreenshot,
  ] = useState("");

  const [
    paymentSubmitting,
    setPaymentSubmitting,
  ] = useState(false);

  const [homepage, setHomepage] = useState({
    settings: { show_banner:true, show_categories:true, show_deals:true, show_best_selling:true, show_trust_strip:true },
    trending: [],
    best_selling: [],
    featured: [],
    new_arrivals: [],
  });

  const [offerOpen, setOfferOpen] = useState(false);
  const [heroSlide, setHeroSlide] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);
  const [heroTouchStart, setHeroTouchStart] = useState(null);
  const [pendingBuyNow, setPendingBuyNow] = useState(false);
  const bestSellingSliderRef = useRef(null);

  const PRODUCTS_PER_PAGE = 40;

  useEffect(() => {
    const savedCart =
      localStorage.getItem(
        "meeshoo_cart"
      );

    const savedWishlist =
      localStorage.getItem(
        "meeshoo_wishlist"
      );

    const savedUser =
      localStorage.getItem(
        "meeshoo_user"
      );

    try {
      if (savedCart) {
        setCart(
          JSON.parse(savedCart)
        );
      }

      if (savedWishlist) {
        setWishlist(
          JSON.parse(
            savedWishlist
          )
        );
      }

      if (savedUser && localStorage.getItem("meeshoo_customer_token")) {
        setUser(JSON.parse(savedUser));
      } else if (savedUser) {
        localStorage.removeItem("meeshoo_user");
      }
    } catch {
      localStorage.removeItem(
        "meeshoo_cart"
      );

      localStorage.removeItem(
        "meeshoo_wishlist"
      );

      localStorage.removeItem(
        "meeshoo_user"
      );
    }
  }, []);

  useEffect(() => {
    localStorage.setItem(
      "meeshoo_cart",
      JSON.stringify(cart)
    );
  }, [cart]);

  useEffect(() => {
    localStorage.setItem(
      "meeshoo_wishlist",
      JSON.stringify(wishlist)
    );
  }, [wishlist]);

  useEffect(() => {
    if (user) {
      const { profile_photo, ...safeUser } = user;
      localStorage.setItem("meeshoo_user", JSON.stringify(safeUser));
    }
  }, [user]);

  useEffect(() => {
    if (!localStorage.getItem("meeshoo_customer_token")) return;
    apiFetch("/api/account/profile").then((data) => {
      if (data.user) {
        setUser(data.user);
        setProfileForm({ name: data.user.name || "", phone: data.user.phone || "", state: data.user.state || "", district: data.user.district || "", city: data.user.city || "", address: data.user.address || "", profile_photo: data.user.profile_photo || "" });
        setAddress((current) => ({ ...current, name: data.user.name || current.name, phone: data.user.phone || current.phone, line1: data.user.address || current.line1, city: data.user.city || current.city, state: data.user.state || current.state }));
      }
    }).catch(() => {
      localStorage.removeItem("meeshoo_customer_token");
      localStorage.removeItem("meeshoo_user");
      setUser(null);
    });
  }, []);

  useEffect(() => {
    // Render the last known first page immediately on repeat visits.
    // The live API request below always refreshes it without changing database data.
    try {
      const cached = JSON.parse(localStorage.getItem("meeshoo_products_cache") || "null");
      if (cached && Array.isArray(cached.products) && cached.products.length) {
        setProducts(cached.products.slice(0, PRODUCTS_PER_PAGE));
        setTotalProducts(Number(cached.total || cached.products.length));
        setTotalPages(Number(cached.totalPages || Math.max(1, Math.ceil((cached.total || cached.products.length) / PRODUCTS_PER_PAGE))));
        setLoading(false);
      }
    } catch {}

    loadCategories();
    loadHomepage();
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadProducts(true);
    }, search.trim() ? 250 : 0);

    return () => clearTimeout(timer);
  }, [search, category, sort, page]);

  useEffect(() => {
    const match = window.location.pathname.match(/^\/product\/([^/]+)\/?$/i);
    if (!match) return;
    const slug = decodeURIComponent(match[1]);
    apiFetch(`/api/products/${encodeURIComponent(slug)}`).then((data) => {
      if (data.product) openProduct(data.product);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    const onPop = () => {
      if (!window.location.pathname.startsWith('/product/')) setSelectedProduct(null);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    if (!notice) return;

    const timer =
      setTimeout(() => {
        setNotice("");
      }, 3500);

    return () =>
      clearTimeout(timer);
  }, [notice]);

  async function loadHomepage() {
    try {
      const data = await apiFetch("/api/homepage");
      setHomepage({
        settings: data.settings || {},
        trending: data.trending || [],
        best_selling: data.best_selling || [],
        featured: data.featured || [],
        new_arrivals: data.new_arrivals || [],
      });
      const settings = data.settings || {};
      if (settings.offer_enabled && !sessionStorage.getItem("meeshoo_offer_seen")) {
        setOfferOpen(true);
        sessionStorage.setItem("meeshoo_offer_seen", "1");
      }
    } catch (error) {
      console.error("Homepage load error:", error);
    }
  }

  async function loadProducts(showLoading = true) {
    try {
      if (showLoading) setLoading(true);
      setError("");

      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("limit", String(PRODUCTS_PER_PAGE));
      params.set("sort", sort);
      if (category && category !== "All") params.set("category", category);
      if (search.trim()) params.set("search", search.trim());

      const data = await apiFetch(`/api/products?${params.toString()}`);
      const nextProducts = Array.isArray(data.products) ? data.products : [];

      setProducts(nextProducts);
      setTotalProducts(Number(data.total || 0));
      setTotalPages(Math.max(1, Number(data.totalPages || 1)));

      // Only cache the first/default page. This stays small and makes repeat visits fast.
      if (page === 1 && category === "All" && !search.trim() && sort === "popular") {
        try {
          localStorage.setItem(
            "meeshoo_products_cache",
            JSON.stringify({
              products: nextProducts,
              total: Number(data.total || 0),
              totalPages: Number(data.totalPages || 1),
              savedAt: Date.now(),
            })
          );
        } catch {}
      }
    } catch (err) {
      if (!products.length) {
        setError(err.message || "Products could not be loaded.");
      }
    } finally {
      if (showLoading) setLoading(false);
    }
  }

  async function loadCategories() {
    try {
      const data =
        await apiFetch(
          "/api/categories"
        );

      if (Array.isArray(data.categories)) {
        const hiddenCategories = new Set(["mobile", "mobiles", "mobile accessories", "laptop", "laptops", "laptop accessories"]);
        const serverCategories = data.categories.filter((item) => item && String(item).toLowerCase() !== "grocery" && !hiddenCategories.has(String(item).trim().toLowerCase()));
        setCategories([
          ...new Set([
            ...DEFAULT_CATEGORIES,
            ...serverCategories,
          ].filter((item) => String(item).toLowerCase() !== "grocery")),
        ]);
      }
    } catch {
      setCategories(
        DEFAULT_CATEGORIES
      );
    }
  }

  function notify(message) {
    setNotice(message);
  }

  const filteredProducts = wishlistOnly
    ? products.filter((product) => wishlist.includes(product.id))
    : products;

  const visibleProducts = filteredProducts;
  const filteredBrowse = Boolean(wishlistOnly || search.trim() || (category && category !== "All"));
  // Auto-slide the homepage product rail every 2 seconds.
  // It uses the existing product cards and does not touch cart/payment logic.
  useEffect(() => {
    const slider = bestSellingSliderRef.current;
    if (!slider) return;

    let paused = false;
    const pause = () => { paused = true; };
    const resume = () => { paused = false; };

    slider.addEventListener("mouseenter", pause);
    slider.addEventListener("mouseleave", resume);
    slider.addEventListener("touchstart", pause, { passive: true });
    slider.addEventListener("touchend", resume, { passive: true });

    const timer = window.setInterval(() => {
      if (paused || document.hidden) return;
      const card = slider.querySelector(".mini-card");
      if (!card) return;
      const step = card.getBoundingClientRect().width + 16;
      const atEnd = slider.scrollLeft + slider.clientWidth >= slider.scrollWidth - 8;
      slider.scrollTo({ left: atEnd ? 0 : slider.scrollLeft + step, behavior: "smooth" });
    }, 2000);

    return () => {
      window.clearInterval(timer);
      slider.removeEventListener("mouseenter", pause);
      slider.removeEventListener("mouseleave", resume);
      slider.removeEventListener("touchstart", pause);
      slider.removeEventListener("touchend", resume);
    };
  }, [products.length]);

  const cartCount =
    cart.reduce(
      (sum, item) =>
        sum + Number(item.qty),
      0
    );

  const subtotal =
    cart.reduce(
      (sum, item) =>
        sum +
        Number(item.price) *
          Number(item.qty),
      0
    );

  const total =
    subtotal;

  function toggleWishlist(
    productId
  ) {
    setWishlist(
      (current) =>
        current.includes(productId)
          ? current.filter(
              (id) =>
                id !== productId
            )
          : [
              ...current,
              productId,
            ]
    );
  }

  function addToCart(product, requestedSize = "", requestedColor = "", requestedVariants = {}) {
    const sizes = getProductSizes(product);
    const variantGroups = getProductVariants(product);
    const cleanSize = String(requestedSize || "").trim().toUpperCase();
    const cleanColor = String(requestedColor || "").trim();
    const cleanVariants = Object.fromEntries(Object.entries(requestedVariants || {}).map(([key, value]) => [String(key).trim(), String(value || "").trim()]));
    const colorEntry = Array.isArray(product.colors) ? product.colors.find((entry) => String(entry.name || "").trim() === cleanColor) : null;
    const sizeEntry = sizes.find((entry) => String(entry.size).toUpperCase() === cleanSize);

    if (variantGroups.some((group) => !cleanVariants[group.name] || !group.options.some((option) => option.label === cleanVariants[group.name]))) {
      openProduct(product);
      notify("Please select all variants first.");
      return;
    }
    if (Array.isArray(product.colors) && product.colors.length && !colorEntry) {
      openProduct(product);
      notify("Please select a color first.");
      return;
    }
    if (sizes.length && !sizeEntry) {
      openProduct(product);
      notify("Please select a size first.");
      return;
    }

    const colorStock = colorEntry ? Number(colorEntry.stock || 0) : Infinity;
    const sizeStock = sizeEntry ? Number(sizeEntry.stock || 0) : Number(product.stock || 0);
    const availableStock = Math.min(sizeStock, colorStock);
    if (availableStock <= 0) {
      notify(colorEntry ? `Color ${cleanColor} is out of stock.` : "This product is out of stock.");
      return;
    }

    const basePrice = sizeEntry ? getSizePrice(product, cleanSize) : Number(product.price || 0);
    const price = colorEntry?.price !== null && colorEntry?.price !== undefined && colorEntry?.price !== ""
      ? Number(colorEntry.price)
      : getVariantPrice({ ...product, price: basePrice }, cleanVariants);

    const variantKey = getVariantSelectionKey(cleanVariants);
    const cartKey = `${product.id}__${cleanColor || "NOCOLOR"}__${cleanSize || "NOSIZE"}__${variantKey || "NOVARIANT"}`;
    setCart((current) => {
      const existing = current.find((item) => (item.cartKey || `${item.id}__${item.color || "NOCOLOR"}__${item.size || "NOSIZE"}__${getVariantSelectionKey(item.variants || {})}`) === cartKey);
      if (existing) {
        return current.map((item) => (item.cartKey || `${item.id}__${item.color || "NOCOLOR"}__${item.size || "NOSIZE"}__${getVariantSelectionKey(item.variants || {})}`) === cartKey
          ? { ...item, qty: Math.min(Number(item.qty) + 1, availableStock), stock: availableStock, price }
          : item);
      }
      return [...current, { ...product, cartKey, color: cleanColor || null, size: cleanSize || null, variants: cleanVariants, price, stock: availableStock, qty: 1 }];
    });
    notify(`${Object.values(cleanVariants).filter(Boolean).join(" / ")}${cleanColor ? `${cleanVariants && Object.keys(cleanVariants).length ? " / " : ""}${cleanColor}` : ""}${cleanSize ? ` / Size ${cleanSize}` : ""} added to cart.`.replace(/^ \/ /, ""));
  }

  function buyNow(product, requestedSize = "", requestedColor = "", requestedVariants = {}) {
    const sizes = getProductSizes(product);
    const variantGroups = getProductVariants(product);
    const cleanSize = String(requestedSize || "").trim().toUpperCase();
    const cleanColor = String(requestedColor || "").trim();
    const cleanVariants = Object.fromEntries(Object.entries(requestedVariants || {}).map(([key, value]) => [String(key).trim(), String(value || "").trim()]));
    const colorEntry = Array.isArray(product.colors) ? product.colors.find((entry) => String(entry.name || "").trim() === cleanColor) : null;
    const sizeEntry = sizes.find((entry) => String(entry.size).toUpperCase() === cleanSize);
    if (variantGroups.some((group) => !cleanVariants[group.name] || !group.options.some((option) => option.label === cleanVariants[group.name]))) { openProduct(product); notify("Please select all variants first."); return; }
    if (Array.isArray(product.colors) && product.colors.length && !colorEntry) { openProduct(product); notify("Please select a color first."); return; }
    if (sizes.length && !sizeEntry) { openProduct(product); notify("Please select a size first."); return; }
    const availableStock = Math.min(sizeEntry ? Number(sizeEntry.stock || 0) : Number(product.stock || 0), colorEntry ? Number(colorEntry.stock || 0) : Infinity);
    if (availableStock <= 0) { notify("This selected variant is out of stock."); return; }
    const basePrice = sizeEntry ? getSizePrice(product, cleanSize) : Number(product.price || 0);
    const price = colorEntry?.price !== null && colorEntry?.price !== undefined && colorEntry?.price !== ""
      ? Number(colorEntry.price) : getVariantPrice({ ...product, price: basePrice }, cleanVariants);
    const variantKey = getVariantSelectionKey(cleanVariants);
    const cartKey = `${product.id}__${cleanColor || "NOCOLOR"}__${cleanSize || "NOSIZE"}__${variantKey || "NOVARIANT"}`;
    const item = { ...product, cartKey, color: cleanColor || null, size: cleanSize || null, variants: cleanVariants, price, stock: availableStock, qty: 1 };
    setCart((current) => {
      const other = current.filter((x) => (x.cartKey || `${x.id}__${x.color || "NOCOLOR"}__${x.size || "NOSIZE"}__${getVariantSelectionKey(x.variants || {})}`) !== cartKey);
      return [...other, item];
    });
    setSelectedProduct(null);
    if (!user) { setPendingBuyNow(true); setAuthMode("choice"); setLoginOpen(true); } else { setCheckoutOpen(true); }
  }

  function removeFromCart(
    id,
    size = "",
    color = "",
    variants = {}
  ) {
    const cartKey = `${id}__${String(color || "").trim() || "NOCOLOR"}__${String(size || "").toUpperCase() || "NOSIZE"}__${getVariantSelectionKey(variants) || "NOVARIANT"}`;
    setCart(
      (current) =>
        current.filter(
          (item) =>
            (item.cartKey || `${item.id}__${item.color || "NOCOLOR"}__${item.size || "NOSIZE"}__${getVariantSelectionKey(item.variants || {}) || "NOVARIANT"}`) !== cartKey
        )
    );

    notify(
      "Product removed."
    );
  }

  function changeQuantity(
    id,
    amount,
    size = "",
    color = "",
    variants = {}
  ) {
    const cartKey = `${id}__${String(color || "").trim() || "NOCOLOR"}__${String(size || "").toUpperCase() || "NOSIZE"}__${getVariantSelectionKey(variants) || "NOVARIANT"}`;
    setCart(
      (current) =>
        current
          .map((item) => {
            if (
              (item.cartKey || `${item.id}__${item.color || "NOCOLOR"}__${item.size || "NOSIZE"}__${getVariantSelectionKey(item.variants || {}) || "NOVARIANT"}`) !== cartKey
            ) {
              return item;
            }

            const quantity =
              Math.max(
                0,
                Math.min(
                  Number(
                    item.qty
                  ) +
                    amount,
                  Number(
                    item.stock
                  )
                )
              );

            return {
              ...item,
              qty: quantity,
            };
          })
          .filter(
            (item) =>
              item.qty > 0
          )
    );
  }

  async function openProduct(
    product
  ) {
    const requestId = ++selectedProductRequestRef.current;
    setSelectedProduct(product);
    setSelectedImage(0);
    const productSlug = String(product?.slug || product?.sku || product?.id || "").trim();
    if (productSlug) window.history.pushState({ productSlug }, "", `/product/${encodeURIComponent(productSlug)}`);
    setSuggestedProducts([]);
    setSelectedColor(String(product?.colors?.[0]?.name || ""));
    const initialVariants = Object.fromEntries(getProductVariants(product).map((group) => [group.name, group.options[0]?.label]));
    setSelectedVariants(initialVariants);
    const firstAvailable = getProductSizes(product).find((entry) => Number(entry.stock || 0) > 0);
    setSelectedSize(String(firstAvailable?.size || "").trim().toUpperCase());

    // Product cards intentionally carry only the first image to keep the catalog response small.
    // Fetch the complete product only when the customer opens its details.
    try {
      const lookup = product.slug || product.sku || product.id;
      const data = await apiFetch(`/api/products/${encodeURIComponent(lookup)}`);
      if (requestId === selectedProductRequestRef.current && data.product && String(data.product.id) === String(product.id)) {
        setSelectedProduct(data.product);
        setSelectedImage(0);
        setSelectedColor(String(data.product?.colors?.[0]?.name || ""));
        const detailVariants = Object.fromEntries(getProductVariants(data.product).map((group) => [group.name, group.options[0]?.label]));
        setSelectedVariants(detailVariants);
        const detailSize = getProductSizes(data.product).find((entry) => Number(entry.stock || 0) > 0);
        setSelectedSize(String(detailSize?.size || "").trim().toUpperCase());
        try {
          const suggestionData = await apiFetch(`/api/products/${encodeURIComponent(data.product.slug || data.product.sku || data.product.id)}/suggestions`);
          if (requestId === selectedProductRequestRef.current) {
            const exactRelated = (Array.isArray(suggestionData.products) ? suggestionData.products : []).filter((item) => String(item.id) !== String(data.product.id) && String(item.category || "").toLowerCase() === String(data.product.category || "").toLowerCase() && (!data.product.subcategory || String(item.subcategory || "").toLowerCase() === String(data.product.subcategory).toLowerCase()));
            setSuggestedProducts(exactRelated);
          }
        } catch { if (requestId === selectedProductRequestRef.current) setSuggestedProducts([]); }
      }
    } catch (error) {
      console.warn("Product detail refresh failed:", error);
    }
  }

  function updateAddress(
    event
  ) {
    const {
      name,
      value,
    } = event.target;

    setAddress(
      (current) => ({
        ...current,
        [name]: value,
      })
    );
  }

  async function loadCustomerOrders() {
    if (!localStorage.getItem("meeshoo_customer_token")) return;
    setAccountBusy(true);
    try {
      const data = await apiFetch("/api/orders");
      setCustomerOrders(Array.isArray(data.orders) ? data.orders : []);
    } catch (error) {
      notify(error.message || "Unable to load your orders.");
    } finally {
      setAccountBusy(false);
    }
  }

  async function saveCustomerProfile(event) {
    event.preventDefault();
    setAccountBusy(true);
    try {
      const data = await apiFetch("/api/account/profile", {
        method: "PUT",
        body: JSON.stringify(profileForm),
      });
      setUser(data.user);
      setProfileForm({ name: data.user.name || "", phone: data.user.phone || "", state: data.user.state || "", district: data.user.district || "", city: data.user.city || "", address: data.user.address || "", profile_photo: data.user.profile_photo || "" });
      notify("Your account details have been saved.");
    } catch (error) {
      notify(error.message || "Unable to save your profile.");
    } finally {
      setAccountBusy(false);
    }
  }

  async function handleCustomerPhoto(event, target = "register") {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const image = await compressProductImage(file);
      if (target === "register") setRegisterProfile((current) => ({ ...current, profile_photo: image }));
      else setProfileForm((current) => ({ ...current, profile_photo: image }));
    } catch (error) {
      notify(error.message || "Unable to process profile photo.");
    } finally {
      event.target.value = "";
    }
  }

  async function loginWithEmail(event) {
    event.preventDefault();
    try {
      const clean = email.trim().toLowerCase();
      const endpoint = authMode === "register" ? "/api/auth/register" : "/api/auth/login";
      const body = authMode === "register"
        ? { email: clean, password, ...registerProfile }
        : { email: clean, password };
      const data = await apiFetch(endpoint, { method: "POST", body: JSON.stringify(body) });
      if (data.token) localStorage.setItem("meeshoo_customer_token", data.token);
      setUser(data.user);
      setAccountTab("profile");
      const nextProfile = { name: data.user.name || "", phone: data.user.phone || "", state: data.user.state || "", district: data.user.district || "", city: data.user.city || "", address: data.user.address || "", profile_photo: data.user.profile_photo || "" };
      setProfileForm(nextProfile);
      setAddress((current) => ({ ...current, name: nextProfile.name, phone: nextProfile.phone, line1: nextProfile.address, city: nextProfile.city, state: nextProfile.state }));
      setLoginOpen(false);
      setEmail("");
      setPassword("");
      setAuthMode("login");
      setRegisterProfile({ name: "", phone: "", state: "", district: "", city: "", address: "", profile_photo: "" });
      if (pendingBuyNow) {
        setPendingBuyNow(false);
        setCheckoutOpen(true);
      }
      notify(authMode === "register" ? "Account created successfully." : "Login successful.");
    } catch (error) {
      notify(error.message || "Unable to sign in.");
    }
  }

  function openCheckout() {
    if (!cart.length) {
      notify(
        "Your cart is empty."
      );
      return;
    }

    if (!user) {
      setCartOpen(false);
      setAuthMode("choice");
      setLoginOpen(true);
      return;
    }

    setCartOpen(false);
    setGiftCodeInput("");
    setAppliedGiftCode(null);
    setCheckoutOpen(true);
  }

  async function applyGiftCode() {
    if (!giftCodeInput.trim()) {
      notify("Enter a gift code.");
      return;
    }

    setGiftCodeLoading(true);

    try {
      const data = await apiFetch("/api/gift-codes/validate", {
        method: "POST",
        body: JSON.stringify({
          code: giftCodeInput.trim().toUpperCase(),
          items: cart.map(item => ({
            id: item.id,
            quantity: Number(item.qty),
          })),
        }),
      });

      setAppliedGiftCode({
        code: data.code,
        discount_amount: Number(data.discount_amount || 0),
      });

      notify(data.message || "Gift code applied successfully.");
    } catch (err) {
      setAppliedGiftCode(null);
      notify(err.message);
    } finally {
      setGiftCodeLoading(false);
    }
  }
  async function createOrder() {
    if (!user) {
      setAuthMode("choice");
      setLoginOpen(true);
      return;
    }

    if (
      !address.name.trim()
    ) {
      notify(
        "Enter your full name."
      );
      return;
    }

    if (
      !/^[6-9]\d{9}$/.test(
        address.phone.trim()
      )
    ) {
      notify(
        "Enter a valid 10-digit mobile number."
      );
      return;
    }

    if (
      !address.line1.trim()
    ) {
      notify(
        "Enter your address."
      );
      return;
    }

    if (
      !address.city.trim()
    ) {
      notify(
        "Enter your city."
      );
      return;
    }

    if (
      !address.state.trim()
    ) {
      notify(
        "Enter your state."
      );
      return;
    }

    if (
      !/^\d{6}$/.test(
        address.pincode.trim()
      )
    ) {
      notify(
        "Enter a valid 6-digit PIN."
      );
      return;
    }

    try {
      const data =
        await apiFetch(
          "/api/payments/create-order",
          {
            method: "POST",
            body: JSON.stringify({
              customer: {
                email:
                  user.email,
                name:
                  address.name.trim(),
                phone:
                  address.phone.trim(),
              },

              address: {
                line1:
                  address.line1.trim(),
                city:
                  address.city.trim(),
                state:
                  address.state.trim(),
                pincode:
                  address.pincode.trim(),
              },

              gift_code: appliedGiftCode?.code || "",

              items: cart.map(
                (item) => ({
                  id: item.id,
                  color: item.color || null,
                  size: item.size || null,
                  variants: item.variants || {},
                  quantity: Number(item.qty),
                })
              ),
            }),
          }
        );

      setOrderInfo(data);

      setCheckoutOpen(false);
      setPaymentOpen(true);

      setPaymentSettings(
        data.payment
      );

      await loadProducts(false);
    } catch (err) {
      notify(
        err.message
      );
    }
  }

  async function submitUPI() {
    if (!orderInfo?.order_id) {
      notify(
        "Order information is missing."
      );
      return;
    }

    if (!utr.trim()) {
      notify(
        "Enter your UTR / transaction reference."
      );
      return;
    }

    try {
      setPaymentSubmitting(
        true
      );

      await apiFetch(
        "/api/payments/upi/submit",
        {
          method: "POST",
          body: JSON.stringify({
            order_id:
              orderInfo.order_id,

            email:
              user?.email,

            transaction_reference:
              utr.trim(),

            payment_screenshot_url:
              paymentScreenshot.trim(),
          }),
        }
      );

      setCart([]);

      setPaymentOpen(false);

      setUtr("");

      setPaymentScreenshot(
        ""
      );

      notify(
        "Payment details submitted. Your order is waiting for verification."
      );
    } catch (err) {
      notify(
        err.message
      );
    } finally {
      setPaymentSubmitting(
        false
      );
    }
  }

  function goToPage(
    number
  ) {
    setPage(
      Math.max(
        1,
        Math.min(
          number,
          totalPages
        )
      )
    );

    window.scrollTo({
      top: 0,
      behavior: "smooth",
    });
  }

  const fallbackBanners = [
    { id: "fashion", label: "MEGA FASHION SALE", title: "Refresh Your Everyday Style", description: "Fresh looks and everyday essentials at prices you'll love.", discount: "UP TO 60% OFF", button_text: "Shop Fashion", link: "#catalog", theme: "fashion", image: "/banners/fashion-sale.svg", active: true },
    { id: "electronics", label: "ELECTRONICS SPECIAL", title: "Upgrade Your Tech", description: "Discover smart picks for work, play and everything between.", discount: "SPECIAL DEALS", button_text: "Explore Electronics", link: "#catalog", theme: "electronics", image: "/banners/electronics-special.svg", active: true },
    { id: "beauty", label: "BEAUTY & LIFESTYLE", title: "A Little More You", description: "Explore beauty, self-care and lifestyle favourites.", discount: "NEW FINDS", button_text: "Explore Collection", link: "#catalog", theme: "beauty", image: "/banners/beauty-lifestyle.svg", active: true },
    { id: "footwear", label: "TRENDING FOOTWEAR", title: "Step Into Something New", description: "Find your next everyday favourite, from casual to classic.", discount: "TRENDING NOW", button_text: "Shop Footwear", link: "#catalog", theme: "footwear", image: "/banners/footwear-trending.svg", active: true },
  ];
  const sourceBanners = Array.isArray(homepage.settings.banners) && homepage.settings.banners.length
    ? homepage.settings.banners
    : fallbackBanners;
  const bannerArtwork = {
    fashion: "/banners/fashion-sale.svg",
    electronics: "/banners/electronics-special.svg",
    beauty: "/banners/beauty-lifestyle.svg",
    footwear: "/banners/footwear-trending.svg",
  };
  const heroBanners = sourceBanners.map((item, index) => ({
    ...item,
    image: item.image || (index === 0 && (homepage.settings.desktop_banner || homepage.settings.offer_image || homepage.settings.mobile_banner)) || bannerArtwork[item.theme] || bannerArtwork.fashion,
  })).filter((item) => item && item.active !== false);
  const activeHeroSlide = heroBanners.length ? heroBanners[Math.min(heroSlide, heroBanners.length - 1)] : null;
  const bannerText = String(homepage.settings.offer_text || "Discover something you'll love.");
  useEffect(() => {
    if (heroBanners.length < 2 || heroPaused || document.hidden) return undefined;
    const timer = window.setInterval(() => setHeroSlide((current) => (current + 1) % heroBanners.length), 5000);
    return () => window.clearInterval(timer);
  }, [heroBanners.length, heroPaused]);
  useEffect(() => { if (heroSlide >= heroBanners.length) setHeroSlide(0); }, [heroBanners.length, heroSlide]);
  function openBannerDestination(destination) {
    const target = String(destination || "#catalog").trim();
    if (target.startsWith("#")) {
      document.querySelector(target)?.scrollIntoView({ behavior: "smooth" });
      return;
    }
    if (/^https:\/\//i.test(target)) window.location.assign(target);
  }

  return (
    <div className="store">
      <style>{STORE_CSS}</style>

      <div className="topbar">
        📣 <strong>{homepage.settings.offer_title || "BIG FESTIVAL SALE"}</strong>
        <span> • 🇮🇳 Made for India • UPI Payments • Easy Checkout</span>
        <button
          className="topbar-button"
          onClick={() => document.getElementById("catalog")?.scrollIntoView({behavior:"smooth"})}
        >
          {homepage.settings.offer_button || "Shop Now"}
        </button>
      </div>

      <header className="header">
        <div className="header-inner">
          <button
            className="logo"
            onClick={() => {
              setCategory("All");
              setSearch("");
              setPage(1);
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          >
            {homepage.settings.logo_image ? <img className="site-logo-image" src={homepage.settings.logo_image} alt="MeeshooShopping" /> : <span className="brand-wordmark">MEESHO<span>SHOPPING</span></span>}
          </button>

          <div className="search">
            <input
              type="search"
              value={search}
              onChange={(event) => { setWishlistOnly(false); setSearch(event.target.value); setPage(1); }}
              placeholder="Search for products, categories or brands..."
            />
            <span className="search-icon">⌕</span>
          </div>

          <div className="header-actions">
            <button className="header-button" onClick={() => { if (!user) setAuthMode("choice"); setLoginOpen(true); }}>
              <span>♙</span>
              <small>My Account</small>
            </button>
            <button className="header-button wishlist-head" aria-label={`Show wishlist, ${wishlist.length} saved products`} onClick={() => { setWishlistOnly((current) => !current); setCategory("All"); setSearch(""); setPage(1); document.getElementById("catalog")?.scrollIntoView({behavior:"smooth"}); }}>
              <span>♡</span>
              <small>Wishlist ({wishlist.length})</small>
            </button>
            <button className="header-button cart-head" onClick={() => setCartOpen(true)}>
              <span>🛒</span>
              <small>Cart <b>({cartCount})</b></small>
            </button>
          </div>
        </div>

        <nav className="main-nav">
          <button className="all-categories" onClick={() => document.getElementById("catalog")?.scrollIntoView({behavior:"smooth"})}>☰ All Categories⌄</button>
          <button className="nav-link active" onClick={() => window.scrollTo({top:0,behavior:"smooth"})}>Home</button>
          <button className="nav-link" onClick={() => document.getElementById("catalog")?.scrollIntoView({behavior:"smooth"})}>Categories</button>
          <button className="nav-link" onClick={() => { setWishlistOnly(false); setCategory("All"); setSearch(""); setSort("new-arrival"); setPage(1); document.getElementById("catalog")?.scrollIntoView({behavior:"smooth"}); }}>New Arrivals</button>
          <button className="nav-link" onClick={() => document.getElementById("trending-products")?.scrollIntoView({behavior:"smooth"})}>Trending Products</button>
          <button className="nav-link hot" onClick={() => { setWishlistOnly(false); setCategory("All"); setSearch(""); setSort("discount"); setPage(1); document.getElementById("catalog")?.scrollIntoView({behavior:"smooth"}); }}>Offers <em>HOT</em></button>
          <button className="nav-link" onClick={() => setNotice("Track Order is available from the Orders section.")}>Track Order</button>
          <a className="nav-link" href={homepage.settings.telegram_url || "https://t.me/MeeshooShopping"} target="_blank" rel="noreferrer">Contact Us</a>
        </nav>
      </header>

      {!filteredBrowse && homepage.settings.show_banner !== false && activeHeroSlide && <section className="hero hero-carousel" aria-label="Featured promotions" onMouseEnter={() => setHeroPaused(true)} onMouseLeave={() => setHeroPaused(false)} onTouchStart={(event) => { setHeroPaused(true); setHeroTouchStart(event.changedTouches?.[0]?.clientX ?? null); }} onTouchEnd={(event) => { const endX = event.changedTouches?.[0]?.clientX; if (heroTouchStart !== null && typeof endX === "number" && Math.abs(endX - heroTouchStart) > 45 && heroBanners.length > 1) setHeroSlide((current) => (current + (endX < heroTouchStart ? 1 : -1) + heroBanners.length) % heroBanners.length); setHeroTouchStart(null); setHeroPaused(false); }}>
        <div className="hero-viewport">
          <div className="hero-track" style={{ transform: `translateX(-${heroSlide * 100}%)` }}>
            {heroBanners.map((slide, index) => {
              const fallbackArtwork = bannerArtwork[slide.theme] || bannerArtwork.fashion;
              return <article className={`hero-card hero-theme-${slide.theme || "fashion"}`} key={slide.id || index} aria-hidden={index !== heroSlide}>
                <div className="hero-copy">
                  <span className="hero-kicker">{slide.label || "FEATURED OFFER"}</span>
                  <h1>{slide.title || "Discover something you'll love"}</h1>
                  <p>{slide.description || "Explore the latest collection at MeeshooShopping."}</p>
                  {slide.discount && <strong className="hero-discount-text">{slide.discount}</strong>}
                  <button className="hero-button" onClick={() => openBannerDestination(slide.link)}>{slide.button_text || "Shop Now"} <span>→</span></button>
                </div>
                <div className="hero-art">
                  <img src={slide.image || fallbackArtwork} alt={slide.title || "Promotion"} loading={index === heroSlide ? "eager" : "lazy"} decoding="async" onError={(event) => { const image = event.currentTarget; if (image.dataset.fallbackApplied !== "true" && image.src !== new URL(fallbackArtwork, window.location.origin).href) { image.dataset.fallbackApplied = "true"; image.src = fallbackArtwork; } else { image.style.display = "none"; image.parentElement?.classList.add("hero-art-failed"); } }} />
                </div>
              </article>;
            })}
          </div>
        </div>
        {heroBanners.length > 1 && <div className="hero-controls"><button type="button" aria-label="Previous banner" onClick={() => setHeroSlide((current) => (current - 1 + heroBanners.length) % heroBanners.length)}>‹</button><div className="hero-dots">{heroBanners.map((slide, index) => <button key={slide.id || index} type="button" aria-label={`Show banner ${index + 1}`} aria-current={index === heroSlide ? "true" : undefined} className={index === heroSlide ? "active" : ""} onClick={() => setHeroSlide(index)} />)}</div><button type="button" aria-label="Next banner" onClick={() => setHeroSlide((current) => (current + 1) % heroBanners.length)}>›</button></div>}
      </section>}

      {!filteredBrowse && Array.isArray(homepage.settings.offers) && homepage.settings.offers.some((offer) => offer && offer.active !== false) && <section className="home-section offers-showcase" id="top-offers">
        <div className="section-title"><h2>Special Offers</h2><span className="section-subtitle">Promotions from MeeshooShopping</span></div>
        <div className="offers-showcase-grid">{homepage.settings.offers.filter((offer) => offer && offer.active !== false).map((offer) => <article className="offer-tile" key={offer.id}><div className="offer-tile-art">{offer.image ? <img src={offer.image} alt={offer.title || "Offer"} loading="lazy"/> : <span>{offer.discount || "SPECIAL OFFER"}</span>}</div><div className="offer-tile-copy"><small>{offer.discount || "SPECIAL OFFER"}</small><h3>{offer.title || "Explore this offer"}</h3><p>{offer.description || "Explore the latest offers."}</p><button className="secondary" onClick={() => openBannerDestination(offer.link)}>{offer.button_text || "Explore"} →</button></div></article>)}</div>
      </section>}

      {!filteredBrowse && homepage.settings.show_trust_strip !== false && <section className="trust-strip" aria-label="Shopping benefits">
        <div><span>✦</span><strong>Fresh Finds</strong><small>Explore new collections</small></div>
        <div><span>♡</span><strong>Your Wishlist</strong><small>Save products you love</small></div>
        <div><span>🛍️</span><strong>Easy Shopping</strong><small>Browse by category</small></div>
        <div><span>📦</span><strong>Order Updates</strong><small>Stay informed after checkout</small></div>
        <div><span>💬</span><strong>Customer Support</strong><small>We are here to help</small></div>
        <div><span>↻</span><strong>15-Day Replacement Policy</strong><small>Easy replacement support</small></div>
        <a href={homepage.settings.telegram_url || "https://t.me/MeeshooShopping"} target="_blank" rel="noreferrer"><span>✈️</span><strong>24×7 Telegram Support</strong><small>Chat with our support team</small></a>
        <div><span>♥</span><strong>10 Million Trusted Customers</strong><small>Shopping with confidence</small></div>
      </section>}

      {offerOpen && (
        <div className="offer-overlay" onClick={() => setOfferOpen(false)}>
          <div className="offer-popup" onClick={(e) => e.stopPropagation()}>
            <button className="offer-close" onClick={() => setOfferOpen(false)}>×</button>
            {homepage.settings.offer_image && <img src={homepage.settings.offer_image} alt="Offer" />}
            <div className="offer-body">
              <div className="offer-badge">SPECIAL OFFER</div>
              <h2>{homepage.settings.offer_title || "Welcome to MeeshooShopping"}</h2>
              <p>{homepage.settings.offer_text || "Shop our latest deals today."}</p>
              <button className="hero-button" onClick={() => { setOfferOpen(false); document.getElementById("catalog")?.scrollIntoView({behavior:"smooth"}); }}>
                {homepage.settings.offer_button || "Shop Now"}
              </button>
            </div>
          </div>
        </div>
      )}

      {!filteredBrowse && homepage.settings.show_categories !== false && <section className="home-section shop-categories-section" id="shop-categories">
        <div className="section-title">
          <h2>Shop By Categories</h2>
          <button className="text-link" onClick={() => document.getElementById("catalog")?.scrollIntoView({behavior:"smooth"})}>View All →</button>
        </div>
        <div className="category-showcase-grid">
          {categories.filter((item) => item !== "All" && !["grocery", "mobile", "mobiles", "mobile accessories", "laptop", "laptops", "laptop accessories"].includes(String(item).trim().toLowerCase())).map((item) => (
            <button key={`show-${item}`} className="category-tile" onClick={() => { setCategory(item); document.getElementById("catalog")?.scrollIntoView({behavior:"smooth"}); }}>
              <span>{({All:"🛍️",Women:"👗",Men:"👔",Electronics:"🎧",Beauty:"💄",Footwear:"👟",Home:"🛋️",Kitchen:"🍳",Accessories:"👜",Kids:"🧸",Sports:"⚽",Bags:"👜",Jewellery:"💎",Watches:"⌚"})[item] || "🛍️"}</span>
              <b>{item}</b>
            </button>
          ))}
        </div>
      </section>}

      {!filteredBrowse && homepage.settings.show_deals !== false && products.some((product) => Number(product.discount) > 0) && <section className="deals-section">
        <div className="section-title">
          <h2>⚡ Top Discounts</h2>
          <span className="deal-timer">Offers on available products</span>
        </div>
        <div className="deals-grid">
          {[...products].filter((product) => Number(product.discount) > 0).sort((a, b) => Number(b.discount) - Number(a.discount)).slice(0, 5).map((product) => (
            <article className="deal-card" key={`deal-${product.id}`} onClick={() => openProduct(product)}>
              <div className="deal-image">
                <span>SALE</span>
                <img src={product.images?.[0] || "/banners/product-placeholder.svg"} onError={(event) => { event.currentTarget.src = "/banners/product-placeholder.svg"; }} alt={product.name} />
              </div>
              <div className="deal-body">
                <strong>{product.name}</strong>
                {Number(product.rating) > 0 && <span>★ {Number(product.rating).toFixed(1)}</span>}
                <div><b>{formatPrice(product.price)}</b> <del>{formatPrice(product.mrp || product.price)}</del></div>
              </div>
            </article>
          ))}
        </div>
      </section>}

      {!filteredBrowse && (homepage.trending || []).length > 0 && <section className="home-section slider-section" id="trending-products">
        <div className="section-title">
          <h2>{homepage.settings.trending_title || "Trending Products"}</h2>
          <span className="result-count">Selected by Admin</span>
        </div>
        <div className="product-slider" ref={bestSellingSliderRef}>
          {homepage.trending.map((product) => (
            <article className="mini-card" key={`best-${product.id}`} onClick={() => openProduct(product)}>
              <img src={product.images?.[0] || "/banners/product-placeholder.svg"} onError={(event) => { event.currentTarget.src = "/banners/product-placeholder.svg"; }} alt={product.name} />
              <div className="mini-card-body">
                <strong>{product.name}</strong>
                {Number(product.rating) > 0 && <span>★ {Number(product.rating).toFixed(1)}</span>}
                <b>{formatPrice(product.price)}</b>
              </div>
            </article>
          ))}
        </div>
      </section>}

      {!filteredBrowse && homepage.settings.show_best_selling !== false && (homepage.best_selling || []).length > 0 && <section className="home-section slider-section" id="best-selling">
        <div className="section-title"><h2>{homepage.settings.best_selling_title || "Best Selling Products"}</h2><span className="result-count">Popular picks</span></div>
        <div className="product-slider">{homepage.best_selling.map((product) => <article className="mini-card" key={`selling-${product.id}`} onClick={() => openProduct(product)}><img src={product.images?.[0] || "/banners/product-placeholder.svg"} onError={(event) => { event.currentTarget.src = "/banners/product-placeholder.svg"; }} alt={product.name} loading="lazy" decoding="async"/><div className="mini-card-body"><strong>{product.name}</strong>{Number(product.rating) > 0 && <span>★ {Number(product.rating).toFixed(1)}</span>}<b>{formatPrice(product.price)}</b></div></article>)}</div>
      </section>}

      {!filteredBrowse && (homepage.featured || []).length > 0 && <section className="home-section slider-section" id="featured-collections">
        <div className="section-title"><h2>Featured Collections</h2><span className="result-count">Selected products</span></div>
        <div className="product-slider">{homepage.featured.map((product) => <article className="mini-card" key={`featured-${product.id}`} onClick={() => openProduct(product)}><img src={product.images?.[0] || "/banners/product-placeholder.svg"} onError={(event) => { event.currentTarget.src = "/banners/product-placeholder.svg"; }} alt={product.name} loading="lazy" decoding="async"/><div className="mini-card-body"><strong>{product.name}</strong>{Number(product.rating) > 0 && <span>★ {Number(product.rating).toFixed(1)}</span>}<b>{formatPrice(product.price)}</b></div></article>)}</div>
      </section>}

      {!filteredBrowse && (homepage.new_arrivals || []).length > 0 && <section className="home-section slider-section" id="new-arrivals">
        <div className="section-title"><h2>New Arrivals</h2><span className="result-count">Recently added</span></div>
        <div className="product-slider">{homepage.new_arrivals.map((product) => <article className="mini-card" key={`arrival-${product.id}`} onClick={() => openProduct(product)}><img src={product.images?.[0] || "/banners/product-placeholder.svg"} onError={(event) => { event.currentTarget.src = "/banners/product-placeholder.svg"; }} alt={product.name} loading="lazy" decoding="async"/><div className="mini-card-body"><strong>{product.name}</strong>{Number(product.rating) > 0 && <span>★ {Number(product.rating).toFixed(1)}</span>}<b>{formatPrice(product.price)}</b></div></article>)}</div>
      </section>}

      <main
        className="content"
        id="catalog"
      >
        <div className="section-title">
          <h2>
            {wishlistOnly ? "Your Wishlist" : "Explore Products"}
          </h2>

          <span className="result-count">
            {(wishlistOnly ? visibleProducts.length : products.length).toLocaleString(
              "en-IN"
            )}{" "}
            products
          </span>
        </div>

        <div className="categories">
          {categories.filter((item) => !["grocery", "mobile", "mobiles", "mobile accessories", "laptop", "laptops", "laptop accessories"].includes(String(item).trim().toLowerCase())).map(
            (item) => (
              <button
                key={item}
                className={`category ${
                  category === item
                    ? "active"
                    : ""
                }`}
                onClick={() => {
                  setWishlistOnly(false);
                  setCategory(item);
                  setPage(1);
                }}
              >
                <span className="category-icon">{({All:"🛍️",Women:"👗",Men:"👔",Electronics:"📱",Mobiles:"📱","Mobile Accessories":"📱",Laptops:"💻","Laptop Accessories":"💻",Beauty:"💄",Footwear:"👟",Home:"🏠",Kitchen:"🍳",Accessories:"👜",Kids:"🧸",Sports:"⚽",Bags:"👜",Jewellery:"💎",Watches:"⌚"})[item] || "🛍️"}</span> {item}
              </button>
            )
          )}
        </div>

        <div className="toolbar">
          <span className="result-count">
            Showing{" "}
            {totalProducts
              ? (page - 1) * PRODUCTS_PER_PAGE + 1
              : 0}
            –
            {Math.min(
              page * PRODUCTS_PER_PAGE,
              totalProducts
            )}{" "}
            of{" "}
            {totalProducts}
          </span>

          <select
            className="sort"
            value={sort}
            onChange={(event) => {
              setSort(event.target.value);
              setPage(1);
            }}
          >
            <option value="popular">
              Popular
            </option>

            <option value="rating">
              Highest Rated
            </option>

            <option value="discount">
              Biggest Discount
            </option>

            <option value="price-low">
              Price: Low to High
            </option>

            <option value="price-high">
              Price: High to Low
            </option>
          </select>
        </div>

        {loading ? (
          <div className="empty">
            <h3>
              Loading products...
            </h3>

            <p>
              Please wait.
            </p>
          </div>
        ) : error ? (
          <div className="empty">
            <h3>
              Products could not
              be loaded
            </h3>

            <p>{error}</p>

            <button
              className="primary"
              onClick={
                loadProducts
              }
            >
              Try Again
            </button>
          </div>
        ) : visibleProducts.length ===
          0 ? (
          <div className="empty">
            <h3>
              No products found
            </h3>

            <p>
              {wishlistOnly ? "Tap the heart on a product to save it here, or use Wishlist again to return to all products." : "Try another category or search."}
            </p>
          </div>
        ) : (
          <div className="grid">
            {visibleProducts.map(
              (product) => (
                <article
                  className="card"
                  key={product.id}
                  role="group"
                  tabIndex={0}
                  aria-label={`${product.name}. Activate to view product details.`}
                  onClick={() => openProduct(product)}
                  onKeyDown={(event) => { if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); openProduct(product); } }}
                >
                  <div className="image-wrap">
                    <img
                      src={product.images?.[0] || "/banners/product-placeholder.svg"}
                      onError={(event) => { event.currentTarget.src = "/banners/product-placeholder.svg"; }}
                      alt={product.name}
                      loading="lazy"
                      decoding="async"
                    />

                    {Number(
                      product.discount
                    ) > 0 && (
                      <span className="discount">
                        {
                          product.discount
                        }
                        % OFF
                      </span>
                    )}

                    <button
                      className="heart"
                      onClick={(event) => {
                        event.stopPropagation();
                        toggleWishlist(product.id);
                      }}
                    >
                      {wishlist.includes(
                        product.id
                      )
                        ? "♥"
                        : "♡"}
                    </button>
                  </div>

                  <div className="card-body">
                    <div className="category-label">
                      {
                        product.category
                      }
                    </div>

                    <div className="product-name">
                      {
                        product.name
                      }
                    </div>

                    {getProductSizes(product).length > 0 && !selectedSize && (
                    <p className="stock-detail" style={{ marginTop: 8 }}>Select an available size to continue.</p>
                  )}

                  {Number(product.rating) > 0 && Number(product.reviews) > 0 && <div className="rating">
                    ★ {Number(product.rating).toFixed(1)} · {Number(product.reviews)} reviews
                  </div>}

                    <div className="price-line">
                      <span className="price">
                        {formatPrice(
                          product.price
                        )}
                      </span>

                      {Number(
                        product.mrp
                      ) >
                        Number(
                          product.price
                        ) && (
                        <span className="mrp">
                          {formatPrice(
                            product.mrp
                          )}
                        </span>
                      )}
                    </div>

                    <div className="stock-small">
                      {Number(
                        product.stock
                      ) > 0
                        ? `In stock: ${product.stock}`
                        : "Out of stock"}
                    </div>

                    <div className="actions">
                      <button
                        className="primary buy-now-card"
                        onClick={(event) => { event.stopPropagation(); buyNow(product); }}
                      >
                        ⚡ Buy Now
                      </button>
                      <button
                        className="secondary"
                        onClick={(event) => { event.stopPropagation(); openProduct(product); }}
                      >
                        View Details
                      </button>
                      <button
                        className="secondary cart-card-button"
                        disabled={Number(product.stock) <= 0 && getProductSizes(product).length === 0}
                        onClick={(event) => { event.stopPropagation(); addToCart(product); }}
                      >
                        🛒 Add to Cart
                      </button>
                    </div>
                  </div>
                </article>
              )
            )}
          </div>
        )}

        {totalPages > 1 && (
          <div className="pagination">
            <button
              className="page-button"
              disabled={
                page === 1
              }
              onClick={() =>
                goToPage(
                  page - 1
                )
              }
            >
              ‹
            </button>

            {Array.from(
              {
                length:
                  Math.min(
                    totalPages,
                    7
                  ),
              },
              (_, index) => {
                let number;

                if (
                  totalPages <=
                  7
                ) {
                  number =
                    index + 1;
                } else if (
                  page <= 4
                ) {
                  number =
                    index + 1;
                } else if (
                  page >=
                  totalPages - 3
                ) {
                  number =
                    totalPages -
                    6 +
                    index;
                } else {
                  number =
                    page -
                    3 +
                    index;
                }

                return (
                  <button
                    key={number}
                    className={`page-button ${
                      page === number
                        ? "active"
                        : ""
                    }`}
                    onClick={() =>
                      goToPage(
                        number
                      )
                    }
                  >
                    {number}
                  </button>
                );
              }
            )}

            <button
              className="page-button"
              disabled={
                page ===
                totalPages
              }
              onClick={() =>
                goToPage(
                  page + 1
                )
              }
            >
              ›
            </button>
          </div>
        )}
      </main>

      <footer className="footer">
        <div className="footer-brand">{homepage.settings.logo_image ? <img className="site-logo-image footer-logo-image" src={homepage.settings.logo_image} alt="MeeshooShopping" /> : <strong className="brand-wordmark footer-wordmark">{homepage.settings.company_name || "MEESHO SHOPPING"}</strong>}</div>
        <p>{homepage.settings.company_about || "Your trusted online shopping destination."}</p>
        <div className="footer-contact">
          <a href={`mailto:${homepage.settings.contact_email || "meeshoshoppinginfo@gmail.com"}`}>📧 {homepage.settings.contact_email || "meeshoshoppinginfo@gmail.com"}</a>
          <a href={homepage.settings.telegram_url || "https://t.me/MeeshooShopping"} target="_blank" rel="noreferrer">✈️ Telegram</a>
        </div>
        <div className="footer-links">About Us • Product Details • Shipping • Returns • Privacy • Terms</div>
      </footer>

      {notice && (
        <div className="notice">
          {notice}
        </div>
      )}

      {selectedProduct && (
        <div
          className="modal-backdrop"
          onMouseDown={() =>
            setSelectedProduct(
              null
            )
          }
        >
          <div
            className="modal"
            onMouseDown={(event) =>
              event.stopPropagation()
            }
          >
            <div className="modal-header">
              <h2>
                Product Details
              </h2>

              <button
                className="close"
                onClick={() =>
                  setSelectedProduct(
                    null
                  )
                }
              >
                ×
              </button>
            </div>

            <div className="modal-content">
              <div className="detail">
                <div>
                  <div className="gallery-main">
                    <img
                      src={
                        (selectedProduct.colors?.find((c) => c.name === selectedColor)?.images?.[selectedImage]) ||
                        (selectedProduct.colors?.find((c) => c.name === selectedColor)?.images?.[0]) ||
                        selectedProduct.images?.[selectedImage] ||
                        selectedProduct.images?.[0] ||
                        "/banners/product-placeholder.svg"
                      }
                      alt={
                        selectedProduct.name
                      }
                    />
                  </div>

                  <div className="thumbnails">
                    {(selectedProduct.colors?.find((c) => c.name === selectedColor)?.images?.length ? selectedProduct.colors.find((c) => c.name === selectedColor).images : (selectedProduct.images || []))
                      .slice(0, 8)
                      .map(
                        (
                          image,
                          index
                        ) => (
                          <button
                            key={`${image}-${index}`}
                            className={`thumbnail ${
                              selectedImage ===
                              index
                                ? "active"
                                : ""
                            }`}
                            onClick={() =>
                              setSelectedImage(
                                index
                              )
                            }
                          >
                            <img
                              src={image}
                              alt={`${selectedProduct.name} ${index + 1}`}
                            />
                          </button>
                        )
                      )}
                  </div>
                </div>

                <div className="detail-info">
                  <div className="category-label">
                    {
                      selectedProduct.category
                    }
                  </div>
                  <small className="product-sku">SKU: {selectedProduct.sku || "Assigned by store"}</small>

                  <h2>
                    {
                      selectedProduct.name
                    }
                  </h2>

                  {getProductVariants(selectedProduct).map((group) => (
                    <div className="size-picker variant-picker" key={group.name}>
                      <div className="size-picker-title">{group.name}: <strong>{selectedVariants[group.name] || group.options[0]?.label}</strong></div>
                      <div className="size-options">
                        {group.options.map((option) => (
                          <button
                            key={`${group.name}-${option.label}`}
                            type="button"
                            className={`size-option ${selectedVariants[group.name] === option.label ? "active" : ""}`}
                            onClick={() => setSelectedVariants((current) => ({ ...current, [group.name]: option.label }))}
                          >
                            {option.label}
                            {option.price !== null && <small>{formatPrice(option.price)}</small>}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}

                  {Array.isArray(selectedProduct.colors) && selectedProduct.colors.length > 0 && (
                    <div className="color-picker">
                      <div className="size-picker-title">Color: <strong>{selectedColor || selectedProduct.colors[0]?.name}</strong></div>
                      <div className="color-options">
                        {selectedProduct.colors.map((color) => (
                          <button key={color.name} type="button" className={`color-option ${selectedColor === color.name ? "active" : ""}`} onClick={() => { setSelectedColor(color.name); setSelectedImage(0); }}>
                            {color.images?.[0] ? <img src={color.images[0]} alt={color.name} /> : <span className="color-dot" style={{background: color.hex || "#ddd"}} />}
                            <span>{color.name}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {getProductSizes(selectedProduct).length > 0 && (
                    <div className="size-picker">
                      <div className="size-picker-title">Select Size</div>
                      <div className="size-options">
                        {getProductSizes(selectedProduct).map((entry) => (
                          <button
                            key={entry.size}
                            type="button"
                            className={`size-option ${selectedSize === String(entry.size).toUpperCase() ? "active" : ""}`}
                            disabled={Number(entry.stock || 0) <= 0}
                            onClick={() => setSelectedSize(String(entry.size).toUpperCase())}
                          >
                            {entry.size}
                            {entry.price !== null && entry.price !== undefined && entry.price !== "" && (
                              <small>{formatPrice(entry.price)}</small>
                            )}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="detail-stock-top">
                    {(() => {
                      const sizeEntry = getProductSizes(selectedProduct).find((x) => String(x.size).toUpperCase() === selectedSize);
                      const colorEntry = selectedProduct.colors?.find((x) => String(x.name) === String(selectedColor));
                      const sizeStock = sizeEntry ? Number(sizeEntry.stock || 0) : Number(selectedProduct.stock || 0);
                      const colorStock = colorEntry ? Number(colorEntry.stock || 0) : Infinity;
                      const available = Math.min(sizeStock, colorStock);
                      return available > 0 ? `Available Stock: ${available}` : "Currently out of stock";
                    })()}
                  </div>

                  <div className="detail-buy detail-buy-top">
                    <button
                      className="primary buy-now-large"
                      disabled={
                        getProductSizes(selectedProduct).length > 0
                          ? !getProductSizes(selectedProduct).some((x) => String(x.size).toUpperCase() === selectedSize && Number(x.stock || 0) > 0)
                          : Number(selectedProduct.stock) <= 0
                      }
                      onClick={() => buyNow(selectedProduct, selectedSize, selectedColor, selectedVariants)}
                    >
                      ⚡ BUY NOW
                    </button>
                    <button
                      className="secondary cart-large"
                      disabled={
                        getProductSizes(selectedProduct).length > 0
                          ? !getProductSizes(selectedProduct).some((x) => String(x.size).toUpperCase() === selectedSize && Number(x.stock || 0) > 0)
                          : Number(selectedProduct.stock) <= 0
                      }
                      onClick={() => addToCart(selectedProduct, selectedSize, selectedColor, selectedVariants)}
                    >
                      🛒 ADD TO CART
                    </button>
                  </div>

                  <div className="rating">
                    ★{" "}
                    {
                      selectedProduct.rating
                    }{" "}
                    ·{" "}
                    {
                      selectedProduct.reviews
                    }{" "}
                    reviews
                  </div>

                  <div className="price-line">
                    <span className="price">
                      {formatPrice((selectedProduct.colors?.find((c) => c.name === selectedColor)?.price ?? getSizePrice(selectedProduct, selectedSize)))}
                    </span>

                    <span className="mrp">
                      {formatPrice(
                        selectedProduct.mrp
                      )}
                    </span>
                  </div>

                  <p className="description">
                    {selectedProduct.description || "Product details will be shown here."}
                  </p>

                  {(selectedProduct.specifications?.length > 0 || selectedProduct.manufacturer_info || selectedProduct.warranty) && (
                    <div className="detail-info-boxes">
                      {selectedProduct.specifications?.length > 0 && <section className="detail-box"><h3>Specifications</h3><div className="spec-grid">{selectedProduct.specifications.map((spec, index) => <div className="spec-row" key={`${spec.key}-${index}`}><strong>{spec.key}</strong><span>{spec.value}</span></div>)}</div></section>}
                      {selectedProduct.manufacturer_info && <section className="detail-box"><h3>Manufacturer Info</h3><p>{selectedProduct.manufacturer_info}</p></section>}
                      {selectedProduct.warranty && <section className="detail-box"><h3>Warranty</h3><p>{selectedProduct.warranty}</p></section>}
                    </div>
                  )}

                  {Array.isArray(homepage.settings.reviews_catalog) && homepage.settings.reviews_catalog.filter((r) => String(r.product_id) === String(selectedProduct.id) && r.active !== false).length > 0 && (
                    <div className="review-list">
                      <h3>Customer Reviews</h3>
                      {homepage.settings.reviews_catalog.filter((r) => String(r.product_id) === String(selectedProduct.id) && r.active !== false).map((r) => (
                        <div className="review-card" key={r.id}>
                          <strong>{r.name}</strong> <span>{"★".repeat(Number(r.stars || 5))}</span>
                          <p>{r.text}</p>
                        </div>
                      ))}
                    </div>
                  )}


                  <p className="stock-detail">
                    {getProductSizes(selectedProduct).length > 0
                      ? (() => {
                          const entry = getProductSizes(selectedProduct).find((x) => String(x.size).toUpperCase() === selectedSize);
                          return entry && Number(entry.stock || 0) > 0
                            ? `Size ${selectedSize} · ${entry.stock} available`
                            : "Select an available size";
                        })()
                      : Number(selectedProduct.stock) > 0
                      ? `In Stock · ${selectedProduct.stock} available`
                      : "Currently out of stock"}
                  </p>

                </div>
              </div>

              {suggestedProducts.length > 0 && (
                <section className="suggestions-section">
                  <div className="section-title"><h2>More from {selectedProduct.category}</h2><span className="result-count">Same category</span></div>
                  <div className="product-slider suggestion-slider">
                    {suggestedProducts.map((product) => (
                      <article className="mini-card" key={`suggest-${product.id}`} onClick={() => openProduct(product)}>
                        <img src={product.images?.[0] || "/banners/product-placeholder.svg"} onError={(event) => { event.currentTarget.src = "/banners/product-placeholder.svg"; }} alt={product.name} />
                        <div className="mini-card-body"><strong>{product.name}</strong>{Number(product.rating) > 0 && <span>★ {Number(product.rating).toFixed(1)}</span>}<b>{formatPrice(product.price)}</b></div>
                      </article>
                    ))}
                  </div>
                </section>
              )}
            </div>
          </div>
        </div>
      )}

      {cartOpen && (
        <Modal
          title={`Your Cart (${cartCount})`}
          close={() =>
            setCartOpen(false)
          }
        >
          {!cart.length ? (
            <div className="empty">
              <h3>
                Your cart is empty
              </h3>
            </div>
          ) : (
            <>
              <div className="cart-items">
                {cart.map(
                  (item) => (
                    <div
                      className="cart-item"
                      key={item.cartKey || `${item.id}__${item.color || "NOCOLOR"}__${item.size || "NOSIZE"}__${getVariantSelectionKey(item.variants || {}) || "NOVARIANT"}`}
                    >
                      <img
                        src={
                          item.images?.[0]
                        }
                        alt={
                          item.name
                        }
                      />

                      <div>
                        <h4>
                          {
                            item.name
                          }
                        </h4>

                        <strong>
                          {formatPrice(item.price)}
                        </strong>
                        {item.color && <small className="cart-size">Color: {item.color}</small>}{item.size && <small className="cart-size">Size: {item.size}</small>}{Object.entries(item.variants || {}).map(([name, value]) => <small className="cart-size" key={`${item.cartKey}-${name}`}>{name}: {value}</small>)}

                        <div className="qty">
                          <button
                            onClick={() =>
                              changeQuantity(item.id, -1, item.size, item.color, item.variants)
                            }
                          >
                            −
                          </button>

                          <strong>
                            {
                              item.qty
                            }
                          </strong>

                          <button
                            onClick={() =>
                              changeQuantity(item.id, 1, item.size, item.color, item.variants)
                            }
                          >
                            +
                          </button>
                        </div>
                      </div>

                      <button
                        className="secondary"
                        onClick={() => removeFromCart(item.id, item.size, item.color, item.variants)}
                      >
                        Remove
                      </button>
                    </div>
                  )
                )}
              </div>

              <div className="summary">
                <div className="summary-row">
                  <span>
                    Subtotal
                  </span>

                  <strong>
                    {formatPrice(
                      subtotal
                    )}
                  </strong>
                </div>

                <div className="summary-row">
                  <span>
                    Delivery
                  </span>

                  <strong>
                    FREE
                  </strong>
                </div>

                <div className="summary-row total-row">
                  <span>
                    Total
                  </span>

                  <strong>
                    {formatPrice(total)}
                  </strong>
                </div>

                <button
                  className="primary full"
                  onClick={
                    openCheckout
                  }
                >
                  Proceed to Checkout
                </button>
              </div>
            </>
          )}
        </Modal>
      )}

      {loginOpen && (
        <Modal
          title={user ? "My Account" : authMode === "choice" ? "Welcome to MeeshooShopping" : authMode === "register" ? "Create Your Account" : "I Have an Account"}
          close={() => setLoginOpen(false)}
          small={!user}
        >
          {user ? (
            <div className="customer-account">
              <div className="account-summary">
                {user.profile_photo ? <img src={user.profile_photo} alt="Profile" className="account-avatar" /> : <div className="account-avatar account-avatar-fallback">{String(user.name || user.email || "C").slice(0,1).toUpperCase()}</div>}
                <div><strong>{user.name || "Customer"}</strong><small>{user.email}</small></div>
              </div>
              <div className="account-tabs">
                <button type="button" className={accountTab === "profile" ? "active" : ""} onClick={() => setAccountTab("profile")}>My Profile</button>
                <button type="button" className={accountTab === "orders" ? "active" : ""} onClick={() => { setAccountTab("orders"); loadCustomerOrders(); }}>My Orders</button>
              </div>
              {accountTab === "profile" ? (
                <form onSubmit={saveCustomerProfile} className="account-profile-form">
                  <div className="field"><label>Profile Photo</label><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => handleCustomerPhoto(event, "profile")} />{profileForm.profile_photo && <img src={profileForm.profile_photo} alt="Profile preview" className="profile-photo-preview" />}</div>
                  <div className="field"><label>Full Name</label><input required value={profileForm.name} onChange={(e) => setProfileForm(v => ({...v,name:e.target.value}))}/></div>
                  <div className="field"><label>Mobile Number</label><input required inputMode="numeric" maxLength={10} value={profileForm.phone} onChange={(e) => setProfileForm(v => ({...v,phone:e.target.value.replace(/\D/g,"").slice(0,10)}))}/></div>
                  <div className="field"><label>Email ID</label><input value={user.email} disabled /></div>
                  <div className="form-grid">
                    <div className="field"><label>State</label><input required value={profileForm.state} onChange={(e) => setProfileForm(v => ({...v,state:e.target.value}))}/></div>
                    <div className="field"><label>District</label><input required value={profileForm.district} onChange={(e) => setProfileForm(v => ({...v,district:e.target.value}))}/></div>
                    <div className="field"><label>City</label><input required value={profileForm.city} onChange={(e) => setProfileForm(v => ({...v,city:e.target.value}))}/></div>
                  </div>
                  <div className="field"><label>Full Address</label><textarea required rows="3" value={profileForm.address} onChange={(e) => setProfileForm(v => ({...v,address:e.target.value}))}/></div>
                  <button className="primary full" disabled={accountBusy}>{accountBusy ? "Saving..." : "Save Profile"}</button>
                </form>
              ) : (
                <div className="customer-orders-panel">
                  {accountBusy ? <p>Loading your orders...</p> : customerOrders.length ? customerOrders.map((order) => {
                    const savedAddress = order.address || {};
                    const addressText = typeof savedAddress === "string" ? savedAddress : [savedAddress.line1, savedAddress.city, savedAddress.state, savedAddress.pincode].filter(Boolean).join(", ");
                    const itemText = Array.isArray(order.items) ? order.items.map((item) => `${item.name} · SKU ${item.sku || "—"} · Qty ${item.quantity}${item.color ? ` · ${item.color}` : ""}${item.size ? ` · Size ${item.size}` : ""}${item.variants ? ` · ${Object.values(item.variants).join(" / ")}` : ""} · ${formatPrice(item.line_total || Number(item.price || 0) * Number(item.quantity || 1))}`).join("; ") : "Order items unavailable";
                    return <article className="customer-order-card" key={order.id}>
                      <div><strong>Order #{order.id}</strong><small>Placed: {new Date(order.created_at).toLocaleString("en-IN")}</small><small>Updated: {order.updated_at ? new Date(order.updated_at).toLocaleString("en-IN") : "—"}</small></div>
                      <b>{formatPrice(order.amount)}</b>
                      <span className="order-status-pill">{String(order.order_status || order.payment_status || "NEW").replaceAll("_"," ")}</span>
                      <small>Payment Status: {String(order.payment_status || "PENDING").replaceAll("_"," ")}</small>
                      <small>Payment Method: {order.payment_method || "—"}</small>
                      <small>Transaction Reference: {order.transaction_reference || "—"}</small>
                      <small>Payment ID: {order.payment_id || "—"}</small>
                      <small>Delivery Address: {addressText || "—"}</small>
                      <small>Items: {itemText}</small>
                      {order.admin_note && <small>Store Note: {order.admin_note}</small>}
                      {order.payment_screenshot_url && <a href={order.payment_screenshot_url} target="_blank" rel="noreferrer">View payment proof</a>}
                    </article>;
                  }) : <div className="empty"><h3>No previous orders found</h3><p>Your orders will appear here after checkout.</p></div>}
                  <button type="button" className="secondary full" onClick={loadCustomerOrders}>Refresh Orders</button>
                </div>
              )}
              <button type="button" className="text-link logout-link" onClick={() => { localStorage.removeItem("meeshoo_customer_token"); localStorage.removeItem("meeshoo_user"); setUser(null); setCustomerOrders([]); setAuthMode("choice"); setLoginOpen(false); notify("You have been logged out."); }}>Logout</button>
            </div>
          ) : authMode === "choice" ? (
            <div className="auth-choice-screen">
              <p className="auth-choice-intro">Continue to your MeeshooShopping account to place orders and track deliveries.</p>
              <button type="button" className="primary full auth-choice-button" onClick={() => { setAuthMode("register"); setPassword(""); }}>Create Account</button>
              <button type="button" className="secondary full auth-choice-button" onClick={() => { setAuthMode("login"); setPassword(""); }}>I Have an Account</button>
            </div>
          ) : (
            <form onSubmit={loginWithEmail}>
              {authMode === "register" && <>
                <div className="field"><label>Name</label><input required value={registerProfile.name} onChange={(e) => setRegisterProfile(v => ({...v,name:e.target.value}))} autoComplete="name" placeholder="Your full name"/></div>
                <div className="field"><label>Mobile Number</label><input required inputMode="numeric" maxLength={10} value={registerProfile.phone} onChange={(e) => setRegisterProfile(v => ({...v,phone:e.target.value.replace(/\D/g,"").slice(0,10)}))} autoComplete="tel" placeholder="10-digit mobile number"/></div>
              </>}
              <div className="field"><label>Email ID</label><input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" required autoComplete="email"/></div>
              {authMode === "register" && <div className="form-grid">
                <div className="field"><label>State</label><input required value={registerProfile.state} onChange={(e) => setRegisterProfile(v => ({...v,state:e.target.value}))} placeholder="State"/></div>
                <div className="field"><label>District</label><input required value={registerProfile.district} onChange={(e) => setRegisterProfile(v => ({...v,district:e.target.value}))} placeholder="District"/></div>
                <div className="field"><label>City</label><input required value={registerProfile.city} onChange={(e) => setRegisterProfile(v => ({...v,city:e.target.value}))} placeholder="City"/></div>
              </div>}
              {authMode === "register" && <div className="field"><label>Full Address</label><textarea required rows="3" value={registerProfile.address} onChange={(e) => setRegisterProfile(v => ({...v,address:e.target.value}))} placeholder="House number, street, area, landmark"/></div>}
              {authMode === "register" && <div className="field"><label>Profile Photo (Optional)</label><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => handleCustomerPhoto(event, "register")}/>{registerProfile.profile_photo && <img src={registerProfile.profile_photo} alt="Profile preview" className="profile-photo-preview"/>}</div>}
              <div className="field"><label>Password</label><input type="password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={authMode === "register" ? 8 : undefined} autoComplete={authMode === "register" ? "new-password" : "current-password"} placeholder={authMode === "register" ? "Create password (minimum 8 characters)" : "Enter your password"} required/>{authMode === "register" && <small className="muted">Use at least 8 characters.</small>}</div>
              <button className="primary full" type="submit">{authMode === "register" ? "Create Account" : "I Have an Account — Login"}</button>
              <button className="text-link auth-mode-toggle" type="button" onClick={() => { setAuthMode("choice"); setPassword(""); }}>Back to options</button>
            </form>
          )}
        </Modal>
      )}

      {checkoutOpen && (
        <Modal
          title="Checkout"
          close={() =>
            setCheckoutOpen(
              false
            )
          }
          small
        >
          <div className="login-info">
            Logged in as{" "}
            {user?.email}
          </div>

          <h3>
            Delivery Details
          </h3>

          {[
            [
              "name",
              "Full Name",
              "Full name",
            ],
            [
              "phone",
              "Mobile Number",
              "10-digit mobile number",
            ],
            [
              "line1",
              "Address",
              "House number, street, area",
            ],
            [
              "city",
              "City",
              "City",
            ],
            [
              "state",
              "State",
              "State",
            ],
            [
              "pincode",
              "PIN Code",
              "6-digit PIN code",
            ],
          ].map(
            ([
              name,
              label,
              placeholder,
            ]) => (
              <div
                className="field"
                key={name}
              >
                <label>
                  {label}
                </label>

                <input
                  name={name}
                  list={name === "city" ? "india-city-options" : name === "state" ? "india-state-options" : undefined}
                  autoComplete={name === "city" ? "address-level2" : name === "state" ? "address-level1" : undefined}
                  value={
                    address[name]
                  }
                  onChange={
                    updateAddress
                  }
                  placeholder={
                    placeholder
                  }
                  maxLength={
                    name ===
                    "phone"
                      ? 10
                      : name ===
                        "pincode"
                      ? 6
                      : undefined
                  }
                />
              </div>
            )
          )}

          <datalist id="india-state-options">{["Andhra Pradesh","Arunachal Pradesh","Assam","Bihar","Chhattisgarh","Goa","Gujarat","Haryana","Himachal Pradesh","Jharkhand","Karnataka","Kerala","Madhya Pradesh","Maharashtra","Manipur","Meghalaya","Mizoram","Nagaland","Odisha","Punjab","Rajasthan","Sikkim","Tamil Nadu","Telangana","Tripura","Uttar Pradesh","Uttarakhand","West Bengal","Delhi","Jammu and Kashmir","Ladakh","Puducherry"].map((item) => <option key={item} value={item} />)}</datalist>
          <datalist id="india-city-options">{["Mumbai","Delhi","New Delhi","Bengaluru","Hyderabad","Ahmedabad","Chennai","Kolkata","Pune","Jaipur","Lucknow","Kanpur","Nagpur","Indore","Bhopal","Patna","Varanasi","Prayagraj","Gorakhpur","Balrampur","Surat","Vadodara","Thane","Nashik","Agra","Noida","Ghaziabad","Meerut","Ranchi","Raipur","Bhubaneswar","Kochi","Coimbatore","Visakhapatnam","Vijayawada","Guntur","Tirupati","Warangal","Mysuru","Mangaluru","Hubballi","Belagavi","Aurangabad","Chhatrapati Sambhajinagar","Kolhapur","Solapur","Amravati","Jabalpur","Gwalior","Ujjain","Sagar","Dewas","Rewa","Kota","Jodhpur","Udaipur","Ajmer","Bikaner","Alwar","Gurugram","Faridabad","Panipat","Sonipat","Ambala","Dehradun","Haridwar","Roorkee","Haldwani","Srinagar","Jammu","Amritsar","Ludhiana","Jalandhar","Patiala","Chandigarh","Shimla","Dharamshala","Siliguri","Durgapur","Asansol","Howrah","Cuttack","Puri","Rourkela","Jamshedpur","Dhanbad","Bokaro","Bilaspur","Korba","Durg","Bhilai","Gaya","Muzaffarpur","Bhagalpur","Purnia","Bareilly","Moradabad","Aligarh","Mathura","Firozabad","Jhansi","Ayodhya","Sultanpur","Azamgarh","Jaunpur","Mirzapur","Basti","Deoria","Kushinagar","Mau","Sitapur","Hardoi","Unnao","Raebareli","Etawah","Mainpuri","Shahjahanpur","Rampur","Saharanpur","Hapur","Bulandshahr","Greater Noida","Panaji","Margao","Vasco da Gama","Puducherry","Imphal","Shillong","Aizawl","Kohima","Agartala","Itanagar","Gangtok"].map((item) => <option key={item} value={item} />)}</datalist>
          <div className="field">
            <label>Gift Code / Coupon</label>
            <div style={{ display: "flex", gap: "8px" }}>
              <input
                value={giftCodeInput}
                onChange={(event) => setGiftCodeInput(event.target.value.toUpperCase())}
                placeholder="Enter gift code"
                disabled={giftCodeLoading || !!appliedGiftCode}
              />
              <button
                type="button"
                className="primary"
                onClick={applyGiftCode}
                disabled={giftCodeLoading || !!appliedGiftCode}
              >
                {giftCodeLoading ? "Applying..." : "Apply"}
              </button>
            </div>
            {appliedGiftCode && (
              <p style={{ color: "green" }}>
                Code {appliedGiftCode.code} applied successfully.
              </p>
            )}
          </div>
          <div className="summary">
            <div className="summary-row">
              <span>Subtotal</span>
              <strong>{formatPrice(total)}</strong>
            </div>
            {appliedGiftCode && (
              <div className="summary-row">
                <span>Gift Code Discount</span>
                <strong>-{formatPrice(appliedGiftCode.discount_amount)}</strong>
              </div>
            )}
            <div className="summary-row">
              <span>
                Items
              </span>

              <strong>
                {cartCount}
              </strong>
            </div>

            <div className="summary-row total-row">
              <span>
                Total
              </span>

              <strong>
                {formatPrice(Math.max(0, total - Number(appliedGiftCode?.discount_amount || 0)))}
              </strong>
            </div>
          </div>

          <button
            className="primary full"
            onClick={
              createOrder
            }
          >
            Continue to UPI Payment
          </button>
        </Modal>
      )}

      {paymentOpen && (
        <Modal
          title="UPI Payment"
          close={() =>
            setPaymentOpen(
              false
            )
          }
          small
        >
          <div className="upi-box">
            <h3>Pay {formatPrice(orderInfo?.amount)}</h3>
            <p className="payment-subtitle">Scan the QR code or choose your UPI app</p>

            {paymentSettings?.upi_id && (() => {
              const upiUri = buildUpiUri({
                upiId: paymentSettings.upi_id,
                name: paymentSettings.upi_name,
                amount: orderInfo?.amount,
                orderId: orderInfo?.order_id,
              });
              const qrUrl = paymentSettings.qr_image || buildQrUrl(upiUri);
              return (
                <>
                  <div className="qr-card">
                    <img className="qr" src={qrUrl} alt="UPI payment QR code" loading="eager" />
                    <strong>{formatPrice(orderInfo?.amount)}</strong>
                    <span>Scan with any UPI app</span>
                  </div>

                  <div className="upi-id-wrap">
                    <span>UPI ID</span>
                    <div className="upi-id">{paymentSettings.upi_id}</div>
                  </div>

                  {paymentSettings?.upi_name && <p className="upi-name">{paymentSettings.upi_name}</p>}

                  <div className="upi-apps-title">Pay with UPI App</div>
                  <div className="upi-app-grid">
                    <button type="button" className="upi-app-button" onClick={() => openUpiApp("gpay", upiUri)}>
                      <span className="upi-logo"><img src="https://cdn.simpleicons.org/googlepay" alt="" /></span><span>Google Pay</span>
                    </button>
                    <button type="button" className="upi-app-button" onClick={() => openUpiApp("phonepe", upiUri)}>
                      <span className="upi-logo"><img src="https://cdn.simpleicons.org/phonepe" alt="" /></span><span>PhonePe</span>
                    </button>
                    <button type="button" className="upi-app-button" onClick={() => openUpiApp("paytm", upiUri)}>
                      <span className="upi-logo"><img src="https://cdn.simpleicons.org/paytm" alt="" /></span><span>Paytm</span>
                    </button>
                    <button type="button" className="upi-app-button" onClick={() => openUpiApp("other", upiUri)}>
                      <span className="upi-logo other-logo">UPI</span><span>Other UPI Apps</span>
                    </button>
                  </div>
                </>
              );
            })()}

            <p className="description">
              {paymentSettings?.instructions || "Complete the payment, then enter your UTR below. Your order will remain pending until payment is verified."}
            </p>
          </div>

          <div className="field">
            <label>
              UTR / Transaction
              Reference
            </label>

            <input
              value={utr}
              onChange={(event) =>
                setUtr(
                  event.target
                    .value
                )
              }
              placeholder="Enter UTR / transaction ID"
            />
          </div>

          <div className="field">
            <label>
              Payment Screenshot
              URL (optional)
            </label>

            <input
              value={
                paymentScreenshot
              }
              onChange={(event) =>
                setPaymentScreenshot(
                  event.target
                    .value
                )
              }
              placeholder="Paste image URL if available"
            />
          </div>

          <button
            className="primary full"
            disabled={
              paymentSubmitting
            }
            onClick={
              submitUPI
            }
          >
            {paymentSubmitting
              ? "Submitting..."
              : "I Have Paid - Submit UTR"}
          </button>
        </Modal>
      )}
    </div>
  );
}

/* =====================================================
   MODAL
   ===================================================== */

function Modal({
  title,
  close,
  children,
  small = false,
}) {
  return (
    <div
      className="modal-backdrop"
      onMouseDown={close}
    >
      <div
        className={`modal ${
          small
            ? "small-modal"
            : ""
        }`}
        onMouseDown={(event) =>
          event.stopPropagation()
        }
      >
        <div className="modal-header">
          <h2>{title}</h2>

          <button
            className="close"
            onClick={close}
          >
            ×
          </button>
        </div>

        <div className="modal-content">
          {children}
        </div>
      </div>
    </div>
  );
}

/* =====================================================
   ADMIN APP
   ===================================================== */

function AdminApp() {
  const [
    adminToken,
    setAdminToken,
  ] = useState(
    getAdminToken()
  );

  const [
    adminEmail,
    setAdminEmail,
  ] = useState("");

  const [
    adminPassword,
    setAdminPassword,
  ] = useState("");

  const [
    adminLoading,
    setAdminLoading,
  ] = useState(false);

  const [tab, setTab] =
    useState("dashboard");

  const [
    dashboard,
    setDashboard,
  ] = useState(null);

  const [
    adminProducts,
    setAdminProducts,
  ] = useState([]);

  const [
    customers,
    setCustomers,
  ] = useState([]);

  const [
    orders,
    setOrders,
  ] = useState([]);

  const [homepageAdmin, setHomepageAdmin] = useState({
    offer_enabled: true,
    offer_title: "Welcome to MeeshooShopping",
    offer_text: "Special offers are waiting for you.",
    offer_button: "Shop Now",
    offer_image: "",
    desktop_banner: "",
    mobile_banner: "",
    logo_image: "",
    offers: [],
    banners: [
      { id: "fashion", label: "MEGA FASHION SALE", title: "Refresh Your Everyday Style", description: "Fresh looks and everyday essentials at prices you'll love.", discount: "UP TO 60% OFF", button_text: "Shop Fashion", link: "#catalog", theme: "fashion", active: true, image: "" },
      { id: "electronics", label: "ELECTRONICS SPECIAL", title: "Upgrade Your Tech", description: "Discover smart picks for work, play and everything between.", discount: "SPECIAL DEALS", button_text: "Explore Electronics", link: "#catalog", theme: "electronics", active: true, image: "" },
      { id: "beauty", label: "BEAUTY & LIFESTYLE", title: "A Little More You", description: "Explore beauty, self-care and lifestyle favourites.", discount: "NEW FINDS", button_text: "Explore Collection", link: "#catalog", theme: "beauty", active: true, image: "" },
      { id: "footwear", label: "TRENDING FOOTWEAR", title: "Step Into Something New", description: "Find your next everyday favourite, from casual to classic.", discount: "TRENDING NOW", button_text: "Shop Footwear", link: "#catalog", theme: "footwear", active: true, image: "" },
    ],
    best_selling_title: "🔥 Best Selling Products",
    company_name: "MEESHO SHOPPING",
    company_about: "Your trusted online shopping destination.",
    contact_email: "meeshoshoppinginfo@gmail.com",
    telegram_url: "https://t.me/MeeshooShopping",
    reviews_catalog: [],
  });

  const [securityLogs, setSecurityLogs] = useState([]);
  const [giftCodes, setGiftCodes] = useState([]);
  const [giftForm, setGiftForm] = useState({ code: "", product_id: "", discount_type: "percent", discount_value: 10, max_uses: 1, expires_at: "" });

  const [
    payment,
    setPayment,
  ] = useState({
    method: "UPI",
    enabled: true,
    upi_id: "",
    upi_name: "",
    qr_image: "",
    instructions: "",
  });

  const [
    productForm,
    setProductForm,
  ] = useState(
    emptyProduct()
  );

  const [
    editingProduct,
    setEditingProduct,
  ] = useState(null);

  const [
    message,
    setMessage,
  ] = useState("");

  const [
    formLoading,
    setFormLoading,
  ] = useState(false);

  useEffect(() => {
    if (adminToken) {
      loadDashboard();
      loadAdminProducts();
      loadCustomers();
      loadOrders();
      loadPayment();
      loadHomepageAdmin();
      loadSecurityLogs();
      loadGiftCodes();
    }
  }, [adminToken]);

  function notify(text) {
    setMessage(text);

    setTimeout(
      () => setMessage(""),
      3500
    );
  }

  async function login(
    event
  ) {
    event.preventDefault();

    try {
      setAdminLoading(true);

      const data =
        await apiFetch(
          "/api/admin/login",
          {
            method: "POST",

            body: JSON.stringify({
              email:
                adminEmail,
              password:
                adminPassword,
            }),
          }
        );

      localStorage.setItem(
        "meeshoo_admin_token",
        data.token
      );

      setAdminToken(
        data.token
      );

      setAdminPassword("");

      notify(
        "Admin login successful."
      );
    } catch (err) {
      notify(
        err.message
      );
    } finally {
      setAdminLoading(false);
    }
  }

  function logout() {
    localStorage.removeItem(
      "meeshoo_admin_token"
    );

    setAdminToken(null);
  }

  async function loadDashboard() {
    try {
      const data =
        await apiFetch(
          "/api/admin/dashboard",
          {
            headers:
              adminHeaders(),
          }
        );

      setDashboard(
        data.stats
      );
    } catch (err) {
      handleAdminError(err);
    }
  }

  async function loadAdminProducts() {
    try {
      const data =
        await apiFetch(
          "/api/admin/products",
          {
            headers:
              adminHeaders(),
          }
        );

      setAdminProducts(
        data.products || []
      );
    } catch (err) {
      handleAdminError(err);
    }
  }

  async function loadCustomers() {
    try {
      const data =
        await apiFetch(
          "/api/admin/customers",
          {
            headers:
              adminHeaders(),
          }
        );

      setCustomers(
        data.customers || []
      );
    } catch (err) {
      handleAdminError(err);
    }
  }

  async function loadOrders() {
    try {
      const data =
        await apiFetch(
          "/api/admin/orders",
          {
            headers:
              adminHeaders(),
          }
        );

      setOrders(
        data.orders || []
      );
    } catch (err) {
      handleAdminError(err);
    }
  }

  async function loadHomepageAdmin() {
    try {
      const data = await apiFetch("/api/admin/homepage", {headers: adminHeaders()});
      if (data.homepage) setHomepageAdmin((current) => ({ ...current, ...data.homepage, banners: Array.isArray(data.homepage.banners) && data.homepage.banners.length ? data.homepage.banners : current.banners }));
    } catch (err) { handleAdminError(err); }
  }

  async function handleHomepageImageFile(event, target) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      setFormLoading(true);
      const compressed = await compressProductImage(file);
      setHomepageAdmin((current) => ({ ...current, [target]: compressed }));
      notify("Banner image selected. Click Save Homepage to publish it.");
    } catch (err) {
      notify(err.message || "Unable to process banner image.");
    } finally {
      setFormLoading(false);
      event.target.value = "";
    }
  }

  function updateAdminBanner(index, patch) {
    setHomepageAdmin((current) => ({ ...current, banners: (Array.isArray(current.banners) ? current.banners : []).map((banner, i) => i === index ? { ...banner, ...patch } : banner) }));
  }

  async function handleAdminBannerImage(event, index) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      setFormLoading(true);
      const image = await compressProductImage(file);
      updateAdminBanner(index, { image });
      notify("Banner image ready. Save Homepage to publish.");
    } catch (err) { notify(err.message || "Unable to process banner image."); }
    finally { setFormLoading(false); event.target.value = ""; }
  }

  async function handleAdminOfferImage(event, index) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      setFormLoading(true);
      const image = await compressProductImage(file);
      setHomepageAdmin((current) => ({ ...current, offers: (current.offers || []).map((offer, i) => i === index ? { ...offer, image } : offer) }));
      notify("Offer image ready. Save Homepage to publish.");
    } catch (err) { notify(err.message || "Unable to process offer image."); }
    finally { setFormLoading(false); event.target.value = ""; }
  }

  async function saveHomepageAdmin() {
    try {
      setFormLoading(true);
      const data = await apiFetch("/api/admin/homepage", {method:"PUT", headers: adminHeaders(), body: JSON.stringify(homepageAdmin)});
      setHomepageAdmin(data.homepage);
      notify("Homepage offer settings saved.");
    } catch (err) { handleAdminError(err); }
    finally { setFormLoading(false); }
  }

  async function loadGiftCodes() {
    try {
      const data = await apiFetch("/api/admin/gift-codes", { headers: adminHeaders() });
      setGiftCodes(data.gift_codes || []);
    } catch (err) { handleAdminError(err); }
  }

  async function createGiftCode(event) {
    event.preventDefault();
    try {
      setFormLoading(true);
      const data = await apiFetch("/api/admin/gift-codes", {
        method: "POST",
        headers: { ...adminHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify(giftForm),
      });
      setGiftCodes(old => [data.gift_code, ...old]);
      setGiftForm({ code: "", product_id: "", discount_type: "percent", discount_value: 10, max_uses: 1, expires_at: "" });
      notify("Gift code created successfully.");
    } catch (err) { handleAdminError(err); }
    finally { setFormLoading(false); }
  }

  async function toggleGiftCode(item) {
    try {
      const data = await apiFetch(`/api/admin/gift-codes/${item.id}`, {
        method: "PATCH", headers: adminHeaders(),
      });
      setGiftCodes(old => old.map(code => code.id === item.id ? data.gift_code : code));
      notify("Gift code status updated.");
    } catch (err) { handleAdminError(err); }
  }
  async function loadSecurityLogs() {
    try {
      const data = await apiFetch("/api/admin/security-log", {headers: adminHeaders()});
      setSecurityLogs(data.logs || []);
    } catch (err) { handleAdminError(err); }
  }

  async function loadPayment() {
    try {
      const data =
        await apiFetch(
          "/api/admin/payment-settings",
          {
            headers:
              adminHeaders(),
          }
        );

      if (data.payment) {
        setPayment(
          data.payment
        );
      }
    } catch (err) {
      handleAdminError(err);
    }
  }

  function handleAdminError(
    err
  ) {
    if (
      String(
        err.message || ""
      ).toLowerCase().includes(
        "session"
      )
    ) {
      logout();
      return;
    }

    notify(
      err.message
    );
  }

  function updateProductForm(
    event
  ) {
    const {
      name,
      value,
    } = event.target;

    setProductForm(
      (current) => ({
        ...current,
        [name]: value,
      })
    );
  }

  async function handleProductImageFiles(event) {
    const files = Array.from(event.target.files || []);
    if (!files.length) return;

    try {
      setFormLoading(true);
      const uploaded = [];
      for (const file of files) {
        uploaded.push(await compressProductImage(file));
      }

      setProductForm((current) => ({
        ...current,
        images: [
          ...(current.images || []).filter(Boolean),
          ...uploaded,
        ],
      }));

      notify(`${uploaded.length} image${uploaded.length === 1 ? "" : "s"} added.`);
    } catch (err) {
      notify(err.message || "Unable to upload images.");
    } finally {
      setFormLoading(false);
      event.target.value = "";
    }
  }

  function removeImageField(index) {
    setProductForm((current) => ({
      ...current,
      images: (current.images || []).filter((_, i) => i !== index),
    }));
  }

  function updateColor(index, field, value) {
    setProductForm((current) => {
      const colors = [...(current.colors || [])];
      colors[index] = { ...colors[index], [field]: value };
      return { ...current, colors };
    });
  }

  async function handleColorImageFiles(index, event) {
    const files = Array.from(event.target.files || []);
    if (!files.length) return;
    try {
      setFormLoading(true);
      const uploaded = [];
      for (const file of files) uploaded.push(await compressProductImage(file));
      setProductForm((current) => {
        const colors = [...(current.colors || [])];
        colors[index] = { ...colors[index], images: [...(colors[index]?.images || []), ...uploaded] };
        return { ...current, colors };
      });
      notify(`${uploaded.length} color image${uploaded.length === 1 ? "" : "s"} added.`);
    } catch (err) {
      notify(err.message || "Unable to upload color images.");
    } finally {
      setFormLoading(false);
      event.target.value = "";
    }
  }

  function removeColor(index) {
    setProductForm((current) => ({ ...current, colors: (current.colors || []).filter((_, i) => i !== index) }));
  }

  function addColor() {
    setProductForm((current) => ({ ...current, colors: [...(current.colors || []), { name: "", hex: "#ffffff", price: "", stock: 0, images: [] }] }));
  }

  function updateVariantGroup(index, field, value) {
    setProductForm((current) => {
      const variants = [...(current.variants || [])];
      variants[index] = { ...variants[index], [field]: value };
      return { ...current, variants };
    });
  }

  function updateVariantOption(groupIndex, optionIndex, value) {
    setProductForm((current) => {
      const variants = [...(current.variants || [])];
      const group = { ...(variants[groupIndex] || {}), options: [...(variants[groupIndex]?.options || [])] };
      group.options[optionIndex] = { ...(group.options[optionIndex] || {}), label: value };
      variants[groupIndex] = group;
      return { ...current, variants };
    });
  }

  function updateVariantOptionPrice(groupIndex, optionIndex, value) {
    setProductForm((current) => {
      const variants = [...(current.variants || [])];
      const group = { ...(variants[groupIndex] || {}), options: [...(variants[groupIndex]?.options || [])] };
      group.options[optionIndex] = { ...(group.options[optionIndex] || {}), price: value };
      variants[groupIndex] = group;
      return { ...current, variants };
    });
  }

  function addVariantGroup() {
    setProductForm((current) => ({ ...current, variants: [...(current.variants || []), { name: "", options: [{ label: "" }] }] }));
  }

  function addVariantOption(groupIndex) {
    setProductForm((current) => {
      const variants = [...(current.variants || [])];
      const group = { ...(variants[groupIndex] || {}), options: [...(variants[groupIndex]?.options || []), { label: "" }] };
      variants[groupIndex] = group;
      return { ...current, variants };
    });
  }

  function removeVariantOption(groupIndex, optionIndex) {
    setProductForm((current) => {
      const variants = [...(current.variants || [])];
      const group = { ...(variants[groupIndex] || {}), options: (variants[groupIndex]?.options || []).filter((_, i) => i !== optionIndex) };
      variants[groupIndex] = group;
      return { ...current, variants };
    });
  }

  function removeVariantGroup(groupIndex) {
    setProductForm((current) => ({ ...current, variants: (current.variants || []).filter((_, i) => i !== groupIndex) }));
  }

  function updateSpecification(index, field, value) {
    setProductForm((current) => {
      const specifications = [...(current.specifications || [])];
      specifications[index] = { ...specifications[index], [field]: value };
      return { ...current, specifications };
    });
  }

  function addSpecification() {
    setProductForm((current) => ({ ...current, specifications: [...(current.specifications || []), { key: "", value: "" }] }));
  }

  function removeSpecification(index) {
    setProductForm((current) => ({ ...current, specifications: (current.specifications || []).filter((_, i) => i !== index) }));
  }

  function updateSize(index, field, value) {
    setProductForm((current) => {
      const sizes = [...(current.sizes || [])];
      sizes[index] = { ...sizes[index], [field]: value };
      return { ...current, sizes };
    });
  }

  function addPresetSizes(type) {
    const preset = SIZE_PRESETS[type] || [];
    setProductForm((current) => {
      const existing = new Set((current.sizes || []).map((x) => String(x.size || "").trim().toUpperCase()));
      const additions = preset.filter((size) => !existing.has(size)).map((size) => ({ size, stock: 0, price: "" }));
      return { ...current, sizes: [...(current.sizes || []), ...additions] };
    });
  }

  function addSizeField() {
    setProductForm((current) => ({
      ...current,
      sizes: [...(current.sizes || []), { size: "", stock: 0, price: "" }],
    }));
  }

  function removeSizeField(index) {
    setProductForm((current) => ({
      ...current,
      sizes: (current.sizes || []).filter((_, i) => i !== index),
    }));
  }

  function editProduct(
    product
  ) {
    setEditingProduct(
      product.id
    );

    setProductForm({
      name:
        product.name ||
        "",

      sku:
        product.sku ||
        "",

      slug:
        product.slug ||
        "",

      category:
        product.category ||
        "",

      gender:
        product.gender ||
        "",

      subcategory:
        product.subcategory ||
        "",

      price:
        product.price ||
        "",

      mrp:
        product.mrp ||
        "",

      stock:
        product.stock ||
        0,

      rating:
        Number(product.rating) > 0 ? Number(product.rating) : 0,

      reviews:
        product.reviews ||
        0,

      sizes: Array.isArray(product.sizes) ? product.sizes : [],
      colors: Array.isArray(product.colors) ? product.colors : [],
      variants: Array.isArray(product.variants) ? product.variants : [],
      specifications: Array.isArray(product.specifications) ? product.specifications : [],
      manufacturer_info: product.manufacturer_info || "",
      warranty: product.warranty || "",

      description:
        product.description ||
        "",

      images:
        product.images?.length
          ? product.images
          : [""],

      active:
        product.active !==
        false,

      trending: Boolean(product.trending),
      best_selling: Boolean(product.best_selling),
      new_arrival: Boolean(product.new_arrival),
      featured: Boolean(product.featured),
    });

    setTab("products");

    window.scrollTo({
      top: 0,
      behavior: "smooth",
    });
  }

  function resetProduct() {
    setEditingProduct(
      null
    );

    setProductForm(
      emptyProduct()
    );
  }

  async function saveProduct(
    event
  ) {
    event.preventDefault();

    try {
      setFormLoading(true);

      const payload = {
        ...productForm,

        price:
          Number(
            productForm.price
          ),

        mrp:
          Number(
            productForm.mrp
          ),

        stock:
          Number(
            productForm.stock
          ),

        rating:
          Number(
            productForm.rating
          ),

        reviews:
          Number(
            productForm.reviews
          ),

        variants: (productForm.variants || []).map((group) => ({
          name: String(group.name || "").trim(),
          options: (group.options || []).map((option) => ({
            label: String(option.label || "").trim(),
            price: option.price === "" || option.price === null || option.price === undefined ? null : Number(option.price),
          })).filter((option) => option.label),
        })).filter((group) => group.name && group.options.length),

        colors: (productForm.colors || []).map((entry) => ({
          name: String(entry.name || "").trim(),
          hex: String(entry.hex || "").trim(),
          price: entry.price === "" || entry.price === null || entry.price === undefined ? null : Number(entry.price),
          stock: Number(entry.stock || 0),
          images: Array.isArray(entry.images) ? entry.images.filter(Boolean) : [],
        })).filter((entry) => entry.name),
        specifications: (productForm.specifications || []).map((entry) => ({
          key: String(entry.key || "").trim(), value: String(entry.value || "").trim()
        })).filter((entry) => entry.key && entry.value),
        manufacturer_info: String(productForm.manufacturer_info || "").trim(),
        warranty: String(productForm.warranty || "").trim(),

        sizes: (productForm.sizes || [])
          .map((entry) => ({
            size: String(entry.size || "").trim().toUpperCase(),
            stock: Number(entry.stock || 0),
            price: entry.price === "" || entry.price === null || entry.price === undefined ? null : Number(entry.price),
          }))
          .filter((entry) => entry.size),

        gender: String(productForm.gender || "").trim(),
        subcategory: String(productForm.subcategory || "").trim(),

        images:
          productForm.images
            .map(
              (x) =>
                String(
                  x
                ).trim()
            )
            .filter(Boolean),
      };

      if (!payload.images.length) {
        throw new Error("Please upload at least one product photo.");
      }

      const data =
        await apiFetch(
          editingProduct
            ? `/api/admin/products/${editingProduct}`
            : "/api/admin/products",
          {
            method:
              editingProduct
                ? "PUT"
                : "POST",

            headers:
              adminHeaders(),

            body:
              JSON.stringify(
                payload
              ),
          }
        );

      notify(
        editingProduct
          ? "Product updated."
          : "Product added."
      );

      resetProduct();

      await loadAdminProducts();
      await loadDashboard();
    } catch (err) {
      handleAdminError(err);
    } finally {
      setFormLoading(false);
    }
  }

  async function deleteProduct(
    id
  ) {
    const confirmed =
      window.confirm(
        "Remove this product from the store?"
      );

    if (!confirmed) {
      return;
    }

    try {
      await apiFetch(
        `/api/admin/products/${id}`,
        {
          method: "DELETE",

          headers:
            adminHeaders(),
        }
      );

      notify(
        "Product removed."
      );

      await loadAdminProducts();
      await loadDashboard();
    } catch (err) {
      handleAdminError(err);
    }
  }

  async function changePayment() {
    try {
      setFormLoading(true);

      await apiFetch(
        "/api/admin/payment-settings",
        {
          method: "PUT",

          headers:
            adminHeaders(),

          body:
            JSON.stringify(
              payment
            ),
        }
      );

      notify(
        "UPI settings saved."
      );
    } catch (err) {
      handleAdminError(err);
    } finally {
      setFormLoading(false);
    }
  }

  async function updatePaymentStatus(
    orderId,
    status
  ) {
    try {
      await apiFetch(
        `/api/admin/orders/${orderId}/payment`,
        {
          method: "PUT",

          headers:
            adminHeaders(),

          body:
            JSON.stringify({
              status,
            }),
        }
      );

      notify(
        `Payment marked ${status}.`
      );

      await loadOrders();
      await loadAdminProducts();
      await loadDashboard();
    } catch (err) {
      handleAdminError(err);
    }
  }

  async function updateOrderStatus(
    orderId,
    status
  ) {
    try {
      await apiFetch(
        `/api/admin/orders/${orderId}/status`,
        {
          method: "PUT",

          headers:
            adminHeaders(),

          body:
            JSON.stringify({
              order_status:
                status,
            }),
        }
      );

      notify(
        "Order status updated."
      );

      await loadOrders();
    } catch (err) {
      handleAdminError(err);
    }
  }

  if (!adminToken) {
    return (
      <div className="admin-page">
        <style>{ADMIN_CSS}</style>

        <div className="admin-login">
          <div className="admin-brand">
            MEESHOO
          </div>

          <h1>
            Admin Panel
          </h1>

          <p>
            Manage products,
            stock, customers,
            orders and UPI
            payments.
          </p>

          <form
            onSubmit={login}
          >
            <div className="field">
              <label>
                Admin Email
              </label>

              <input
                type="email"
                value={
                  adminEmail
                }
                onChange={(
                  event
                ) =>
                  setAdminEmail(
                    event.target
                      .value
                  )
                }
                placeholder="Admin email"
                required
              />
            </div>

            <div className="field">
              <label>
                Admin Password
              </label>

              <input
                type="password"
                value={
                  adminPassword
                }
                onChange={(
                  event
                ) =>
                  setAdminPassword(
                    event.target
                      .value
                  )
                }
                placeholder="Admin password"
                required
              />
            </div>

            <button
              className="primary full"
              disabled={
                adminLoading
              }
            >
              {adminLoading
                ? "Logging in..."
                : "Login to Admin"}
            </button>
          </form>

          {message && (
            <div className="notice static">
              {message}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="admin-page">
      <style>{ADMIN_CSS}</style>

      <header className="admin-header">
        <div>
          <div className="admin-brand">
            MEESHOO
          </div>

          <span>
            Admin Panel
          </span>
        </div>

        <div className="admin-header-actions">
          <button
            className="secondary"
            onClick={() =>
              (window.location.href =
                "/")
            }
          >
            View Store
          </button>

          <button
            className="danger"
            onClick={logout}
          >
            Logout
          </button>
        </div>
      </header>

      <div className="admin-layout">
        <aside className="admin-sidebar">
          {[
            [
              "dashboard",
              "Dashboard",
            ],
            [
              "products",
              "Products",
            ],
            [
              "customers",
              "Customers",
            ],
            [
              "orders",
              "Orders",
            ],
            [
              "payment",
              "UPI Payment",
            ],
            [
              "homepage",
              "Homepage & Offers",
            ],
            [
              "settings",
              "Website Settings & Logo",
            ],
            [
              "reviews",
              "Reviews",
            ],
            [
              "gift-codes",
              "Gift Codes",
            ],
            [
              "security",
              "Security Log",
            ],
          ].map(
            ([key, label]) => (
              <button
                key={key}
                className={
                  tab === key
                    ? "admin-nav active"
                    : "admin-nav"
                }
                onClick={() =>
                  setTab(key)
                }
              >
                {label}
              </button>
            )
          )}
        </aside>

        <main className="admin-main">
          {message && (
            <div className="admin-message">
              {message}
            </div>
          )}

          {tab ===
            "dashboard" && (
            <section>
              <AdminTitle
                title="Dashboard"
                subtitle="Your store overview."
              />

              <div className="stats">
                <Stat
                  label="Products"
                  value={
                    dashboard?.products ??
                    "—"
                  }
                />

                <Stat
                  label="Customers"
                  value={
                    dashboard?.customers ??
                    "—"
                  }
                />

                <Stat
                  label="Orders"
                  value={
                    dashboard?.orders ??
                    "—"
                  }
                />

                <Stat
                  label="Pending Payments"
                  value={
                    dashboard?.pending_payments ??
                    "—"
                  }
                />
              </div>

              <div className="admin-card">
                <h2>
                  Store Management
                </h2>

                <p>
                  Add products from
                  the Products section.
                  Customers will see
                  the same live products
                  on the website.
                </p>

                <button
                  className="primary"
                  onClick={() =>
                    setTab(
                      "products"
                    )
                  }
                >
                  Manage Products
                </button>
              </div>
            </section>
          )}

          {tab ===
            "products" && (
            <section>
              <AdminTitle
                title={
                  editingProduct
                    ? "Edit Product"
                    : "Add Product"
                }
                subtitle="Manage your live product catalog."
              />

              <div className="admin-card">
                <form
                  onSubmit={
                    saveProduct
                  }
                >
                  <div className="form-grid">
                    <AdminField
                      label="Product Name"
                      name="name"
                      value={
                        productForm.name
                      }
                      onChange={
                        updateProductForm
                      }
                      required
                    />

                    <div className="field"><label>Product SKU</label><input name="sku" value={productForm.sku || ""} onChange={updateProductForm} placeholder="Leave blank to auto-generate a unique SKU"/><small className="muted">Every saved product receives its own unique SKU for catalog and Meta Ads matching.</small></div>

                    <AdminField
                      label="Product URL / Slug"
                      name="slug"
                      value={productForm.slug || ""}
                      onChange={updateProductForm}
                      placeholder="iphone-15-pro"
                    />

                    <AdminField
                      label="Category"
                      name="category"
                      value={
                        productForm.category
                      }
                      onChange={
                        updateProductForm
                      }
                      placeholder="Footwear, Electronics, Mobiles..."
                      required
                    />

                    <div className="field">
                      <label>Gender / Audience</label>
                      <select name="gender" value={productForm.gender || ""} onChange={updateProductForm}>
                        <option value="">All / Unisex</option>
                        <option value="Men">Men</option>
                        <option value="Women">Women</option>
                        <option value="Kids">Kids</option>
                      </select>
                    </div>

                    <AdminField
                      label="Subcategory"
                      name="subcategory"
                      value={productForm.subcategory || ""}
                      onChange={updateProductForm}
                      placeholder="Shoes, Slippers, T-Shirt, Jeans, Watch..."
                    />

                    <AdminField
                      label="Selling Price"
                      name="price"
                      type="number"
                      value={
                        productForm.price
                      }
                      onChange={
                        updateProductForm
                      }
                      required
                    />

                    <AdminField
                      label="MRP"
                      name="mrp"
                      type="number"
                      value={
                        productForm.mrp
                      }
                      onChange={
                        updateProductForm
                      }
                      required
                    />

                    <AdminField
                      label="Stock"
                      name="stock"
                      type="number"
                      value={
                        productForm.stock
                      }
                      onChange={
                        updateProductForm
                      }
                      required
                    />

                    <AdminField
                      label="Rating"
                      name="rating"
                      type="number"
                      step="0.1"
                      value={
                        productForm.rating
                      }
                      onChange={
                        updateProductForm
                      }
                    />

                    <AdminField
                      label="Reviews"
                      name="reviews"
                      type="number"
                      value={productForm.reviews}
                      onChange={updateProductForm}
                    />
                  </div>

                  <div className="field">
                    <label>Product Description / Details</label>
                    <textarea
                      rows="5"
                      name="description"
                      value={productForm.description || ""}
                      onChange={updateProductForm}
                      placeholder="Product ke baare mein complete details likho..."
                    />
                  </div>

                  <div className="field">
                    <label>Sizes, Stock & Optional Size Price</label>
                    <p className="muted">Add S, M, L, XL, XXL or any other size. Leave size price empty to use the main selling price.</p>
                    {(productForm.sizes || []).map((entry, index) => (
                      <div className="size-admin-row" key={index}>
                        <input value={entry.size || ""} onChange={(e) => updateSize(index, "size", e.target.value)} placeholder="Size (S/M/L/XL/XXL)" />
                        <input type="number" min="0" value={entry.stock ?? 0} onChange={(e) => updateSize(index, "stock", e.target.value)} placeholder="Stock" />
                        <input type="number" min="0" step="0.01" value={entry.price ?? ""} onChange={(e) => updateSize(index, "price", e.target.value)} placeholder="Price (optional)" />
                        <button type="button" className="danger" onClick={() => removeSizeField(index)}>Remove</button>
                      </div>
                    ))}
                    <div className="size-preset-bar">
                      <span className="muted">Quick sizes:</span>
                      <button type="button" className="secondary" onClick={() => addPresetSizes("clothing")}>S M L XL XXL</button>
                      <button type="button" className="secondary" onClick={() => addPresetSizes("pants")}>28 30 32 34 36</button>
                      <button type="button" className="secondary" onClick={() => addPresetSizes("shoes")}>Shoes 6–11</button>
                      <button type="button" className="secondary" onClick={() => addPresetSizes("belt")}>Belt</button>
                      <button type="button" className="secondary" onClick={() => addPresetSizes("oneSize")}>One Size</button>
                    </div>
                    <button type="button" className="secondary" onClick={addSizeField}>+ Add Custom Size</button>
                  </div>

                  <div className="field">
                    <label>Product Variants (RAM / ROM / Storage / Model)</label>
                    <p className="muted">Ek product me RAM, ROM, Storage, Model ya koi bhi variant group banao. Customer ko product page ke upar box me options milenge.</p>
                    {(productForm.variants || []).map((group, groupIndex) => (
                      <div className="color-admin-card" key={groupIndex}>
                        <div className="form-grid">
                          <input value={group.name || ""} onChange={(e) => updateVariantGroup(groupIndex, "name", e.target.value)} placeholder="Variant name e.g. RAM / ROM / Storage" />
                          <button type="button" className="danger" onClick={() => removeVariantGroup(groupIndex)}>Remove Variant Group</button>
                        </div>
                        {(group.options || []).map((option, optionIndex) => (
                          <div className="size-admin-row" key={optionIndex}>
                            <input value={option.label || ""} onChange={(e) => updateVariantOption(groupIndex, optionIndex, e.target.value)} placeholder="Option e.g. 8 GB / 512 GB / 1 TB" />
                            <input type="number" min="0" step="0.01" value={option.price ?? ""} onChange={(e) => updateVariantOptionPrice(groupIndex, optionIndex, e.target.value)} placeholder="Price (optional)" />
                            <button type="button" className="danger" onClick={() => removeVariantOption(groupIndex, optionIndex)}>Remove</button>
                          </div>
                        ))}
                        <button type="button" className="secondary" onClick={() => addVariantOption(groupIndex)}>+ Add Option</button>
                      </div>
                    ))}
                    <button type="button" className="secondary" onClick={addVariantGroup}>+ Add Variant Group</button>
                  </div>

                  <div className="field">
                    <label>Color Variants (Flipkart-style)</label>
                    <p className="muted">Ek hi product me multiple colors add karo. Har color ke liye naam, stock, optional price aur photos de sakte ho.</p>
                    {(productForm.colors || []).map((color, index) => (
                      <div className="color-admin-card" key={index}>
                        <div className="form-grid">
                          <input value={color.name || ""} onChange={(e) => updateColor(index, "name", e.target.value)} placeholder="Color name e.g. Black" />
                          <input value={color.hex || "#ffffff"} onChange={(e) => updateColor(index, "hex", e.target.value)} placeholder="#000000" />
                          <input type="number" min="0" value={color.stock ?? 0} onChange={(e) => updateColor(index, "stock", e.target.value)} placeholder="Color stock" />
                          <input type="number" min="0" step="0.01" value={color.price ?? ""} onChange={(e) => updateColor(index, "price", e.target.value)} placeholder="Color price (optional)" />
                        </div>
                        <input type="file" accept="image/*" multiple onChange={(e) => handleColorImageFiles(index, e)} disabled={formLoading} />
                        {color.images?.length > 0 && <div className="product-upload-preview">{color.images.map((image, imageIndex) => <div className="upload-preview-card" key={`${index}-${imageIndex}`}><img src={image} alt={color.name} /><button type="button" className="danger" onClick={() => updateColor(index, "images", color.images.filter((_, i) => i !== imageIndex))}>Remove</button></div>)}</div>}
                        <button type="button" className="danger" onClick={() => removeColor(index)}>Remove Color</button>
                      </div>
                    ))}
                    <button type="button" className="secondary" onClick={addColor}>+ Add Color</button>
                  </div>

                  <div className="field">
                    <label>Specifications</label>
                    {(productForm.specifications || []).map((spec, index) => (
                      <div className="spec-admin-row" key={index}>
                        <input value={spec.key || ""} onChange={(e) => updateSpecification(index, "key", e.target.value)} placeholder="Specification e.g. Material" />
                        <input value={spec.value || ""} onChange={(e) => updateSpecification(index, "value", e.target.value)} placeholder="Value e.g. Cotton" />
                        <button type="button" className="danger" onClick={() => removeSpecification(index)}>Remove</button>
                      </div>
                    ))}
                    <button type="button" className="secondary" onClick={addSpecification}>+ Add Specification</button>
                  </div>

                  <div className="form-grid">
                    <div className="field"><label>Manufacturer Info</label><textarea rows="4" name="manufacturer_info" value={productForm.manufacturer_info || ""} onChange={updateProductForm} placeholder="Manufacturer, address, country, brand info..." /></div>
                    <div className="field"><label>Warranty</label><textarea rows="4" name="warranty" value={productForm.warranty || ""} onChange={updateProductForm} placeholder="Warranty period and terms..." /></div>
                  </div>

                  <div className="admin-note">
                  <strong>Automatic QR</strong>
                  <p>Customers automatically get a QR for the exact order amount. You only need to maintain the UPI ID and UPI name.</p>
                </div>

                <div className="field">
                  <label>Product Images</label>

                  <p className="muted">
                    Phone/Gallery se photos directly upload karo. Image URL ki zarurat nahi.
                    Ek product ke liye jitni photos chaho ek saath select kar sakte ho.
                  </p>

                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={handleProductImageFiles}
                    disabled={formLoading}
                  />

                  {productForm.images?.length > 0 && (
                    <div className="product-upload-preview">
                      {productForm.images.map((image, index) => (
                        <div className="upload-preview-card" key={`${index}-${String(image).slice(0, 30)}`}>
                          <img src={image} alt={`Product ${index + 1}`} />
                          <button
                            type="button"
                            className="danger"
                            onClick={() => removeImageField(index)}
                          >
                            Remove
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                  <label className="checkbox">
                    <input
                      type="checkbox"
                      checked={
                        productForm.active
                      }
                      onChange={(
                        event
                      ) =>
                        setProductForm(
                          (
                            current
                          ) => ({
                            ...current,
                            active:
                              event
                                .target
                                .checked,
                          })
                        )
                      }
                    />

                    Show this product
                    on website
                  </label>
                  <div className="product-flags-grid">
                    <label className="checkbox"><input type="checkbox" checked={Boolean(productForm.trending)} onChange={(e) => setProductForm(v => ({...v,trending:e.target.checked}))}/> Show in Trending Products</label>
                    <label className="checkbox"><input type="checkbox" checked={Boolean(productForm.best_selling)} onChange={(e) => setProductForm(v => ({...v,best_selling:e.target.checked}))}/> Best Selling Product</label>
                    <label className="checkbox"><input type="checkbox" checked={Boolean(productForm.featured)} onChange={(e) => setProductForm(v => ({...v,featured:e.target.checked}))}/> Featured Product</label>
                    <label className="checkbox"><input type="checkbox" checked={Boolean(productForm.new_arrival)} onChange={(e) => setProductForm(v => ({...v,new_arrival:e.target.checked}))}/> New Arrival</label>
                  </div>

                  <div className="form-actions">
                    <button
                      className="primary"
                      disabled={
                        formLoading
                      }
                    >
                      {formLoading
                        ? "Saving..."
                        : editingProduct
                        ? "Update Product"
                        : "Add Product"}
                    </button>

                    {editingProduct && (
                      <button
                        type="button"
                        className="secondary"
                        onClick={
                          resetProduct
                        }
                      >
                        Cancel Edit
                      </button>
                    )}
                  </div>
                </form>
              </div>

              <div className="admin-card">
                <div className="table-title">
                  <h2>
                    All Products
                  </h2>

                  <button
                    className="secondary"
                    onClick={
                      loadAdminProducts
                    }
                  >
                    Refresh
                  </button>
                </div>

                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>
                          Product
                        </th>
                        <th>
                          Category
                        </th>
                        <th>
                          Price
                        </th>
                        <th>
                          Stock / Sizes
                        </th>
                        <th>
                          Status
                        </th>
                        <th>
                          Actions
                        </th>
                      </tr>
                    </thead>

                    <tbody>
                      {adminProducts.map(
                        (product) => (
                          <tr
                            key={
                              product.id
                            }
                          >
                            <td>
                              <div className="product-admin">
                                <img
                                  src={
                                    product
                                      .images?.[0]
                                  }
                                  alt=""
                                />

                                <div>
                                  <strong>
                                    {
                                      product.name
                                    }
                                  </strong>

                                  <small>
                                    {
                                      product.sku
                                    }
                                  </small>
                                </div>
                              </div>
                            </td>

                            <td>
                              {
                                product.category
                              }
                            </td>

                            <td>
                              {formatPrice(
                                product.price
                              )}
                            </td>

                            <td>
                              <strong>{product.stock}</strong>
                              {getProductSizes(product).length > 0 && (
                                <small className="muted">{getProductSizes(product).map((x) => `${x.size}:${x.stock}`).join(" · ")}</small>
                              )}
                            </td>

                            <td>
                              {product.active ? (
                                <span className="badge success">
                                  Active
                                </span>
                              ) : (
                                <span className="badge">
                                  Hidden
                                </span>
                              )}
                            </td>

                            <td>
                              <div className="row-actions">
                                <button
                                  className="secondary"
                                  onClick={() =>
                                    editProduct(
                                      product
                                    )
                                  }
                                >
                                  Edit
                                </button>

                                <button
                                  className="danger"
                                  onClick={() =>
                                    deleteProduct(
                                      product.id
                                    )
                                  }
                                >
                                  Delete
                                </button>
                              </div>
                            </td>
                          </tr>
                        )
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          )}

          {tab ===
            "customers" && (
            <section>
              <AdminTitle
                title="Customers"
                subtitle="Customer information from your store."
              />

              <div className="admin-card">
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>
                          Name
                        </th>
                        <th>
                          Email
                        </th>
                        <th>
                          Phone
                        </th>
                        <th>
                          Orders
                        </th>
                        <th>
                          Total Spent
                        </th>
                      </tr>
                    </thead>

                    <tbody>
                      {customers.map(
                        (customer) => (
                          <tr
                            key={
                              customer.id
                            }
                          >
                            <td>
                              {
                                customer.name
                              }
                            </td>

                            <td>
                              {
                                customer.email
                              }
                            </td>

                            <td>
                              {
                                customer.phone
                              }
                            </td>

                            <td>
                              {
                                customer.order_count
                              }
                            </td>

                            <td>
                              {formatPrice(
                                customer.total_spent
                              )}
                            </td>
                          </tr>
                        )
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          )}

          {tab ===
            "orders" && (
            <section>
              <AdminTitle
                title="Orders"
                subtitle="Manage customer orders and payment verification."
              />

              <div className="admin-card">
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>
                          Order
                        </th>
                        <th>
                          Customer
                        </th>
                        <th>
                          Amount
                        </th>
                        <th>
                          Payment
                        </th>
                        <th>
                          Order Status
                        </th>
                        <th>
                          Actions
                        </th>
                      </tr>
                    </thead>

                    <tbody>
                      {orders.map(
                        (order) => (
                          <tr
                            key={
                              order.id
                            }
                          >
                            <td>
                              <strong>
                                {
                                  order.id
                                }
                              </strong>

                              <small>
                                {
                                  order.created_at
                                }
                              </small>
                            </td>

                            <td>
                              <strong>
                                {
                                  order.customer_name
                                }
                              </strong>

                              <small>
                                {
                                  order.email
                                }
                              </small>

                              <small>{order.phone}</small>
                              {order.address && (
                                <small className="order-detail-text">
                                  {typeof order.address === "string" ? order.address : [order.address.line1, order.address.city, order.address.state, order.address.pincode].filter(Boolean).join(", ")}
                                </small>
                              )}
                              {Array.isArray(order.items) && order.items.length > 0 && (
                                <details className="order-items-details">
                                  <summary>View items</summary>
                                  {order.items.map((item, idx) => (
                                    <div key={idx}>{item.name}{item.size ? ` · ${item.size}` : ""}{item.color ? ` · ${item.color}` : ""}{Object.entries(item.variants || {}).map(([name, value]) => ` · ${name}: ${value}`).join("")} × {item.quantity} — {formatPrice(item.line_total ?? Number(item.price || 0) * Number(item.quantity || 0))}</div>
                                  ))}
                                </details>
                              )}
                            </td>

                            <td>
                              {formatPrice(
                                order.amount
                              )}
                            </td>

                            <td>
                              <span className="badge">
                                {
                                  order.payment_status
                                }
                              </span>

                              {order.transaction_reference && (
                                <small>
                                  UTR:{" "}
                                  {
                                    order.transaction_reference
                                  }
                                </small>
                              )}
                            </td>

                            <td>
                              <select
                                value={
                                  order.order_status
                                }
                                onChange={(
                                  event
                                ) =>
                                  updateOrderStatus(
                                    order.id,
                                    event
                                      .target
                                      .value
                                  )
                                }
                              >
                                {[
                                  "NEW",
                                  "CONFIRMED",
                                  "PACKED",
                                  "SHIPPED",
                                  "DELIVERED",
                                  "CANCELLED",
                                ].map(
                                  (
                                    status
                                  ) => (
                                    <option
                                      key={
                                        status
                                      }
                                      value={
                                        status
                                      }
                                    >
                                      {
                                        status
                                      }
                                    </option>
                                  )
                                )}
                              </select>
                            </td>

                            <td>
                              <div className="row-actions">
                                {[
                                  "PENDING_PAYMENT",
                                  "SUBMITTED",
                                ].includes(
                                  order.payment_status
                                ) && (
                                  <>
                                    <button
                                      className="primary"
                                      onClick={() =>
                                        updatePaymentStatus(
                                          order.id,
                                          "PAID"
                                        )
                                      }
                                    >
                                      Mark Paid
                                    </button>

                                    <button
                                      className="danger"
                                      onClick={() => updatePaymentStatus(order.id, "FAILED")}
                                    >
                                      Reject
                                    </button>
                                    <button
                                      className="danger"
                                      onClick={() => updatePaymentStatus(order.id, "CANCELLED")}
                                    >
                                      Cancel
                                    </button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        )
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          )}

          {tab === "homepage" && (
            <section>
              <AdminTitle title="Homepage & Festival Banner" subtitle="Control the top offer bar, large homepage banner, popup and company information." />
              <div className="admin-card">
                <div className="form-grid">
                  <AdminField label="Big Banner Headline / Festival Title" name="offer_title" value={homepageAdmin.offer_title || ""} onChange={(e)=>setHomepageAdmin(v=>({...v,offer_title:e.target.value}))} />
                  <AdminField label="Banner Button Text" name="offer_button" value={homepageAdmin.offer_button || ""} onChange={(e)=>setHomepageAdmin(v=>({...v,offer_button:e.target.value}))} />
                </div>
                <div className="field"><label>Banner Description / Discount Text</label><textarea rows="3" value={homepageAdmin.offer_text || ""} onChange={(e)=>setHomepageAdmin(v=>({...v,offer_text:e.target.value}))}/></div>
                <div className="banner-upload-grid">
                  <div className="field"><label>Desktop Banner — Direct Photo Upload</label><input type="file" accept="image/*" onChange={(e)=>handleHomepageImageFile(e,"desktop_banner")} disabled={formLoading}/><small className="muted">Computer/Desktop banner photo. URL की जरूरत नहीं।</small>{homepageAdmin.desktop_banner && <img className="admin-banner-preview" src={homepageAdmin.desktop_banner} alt="Desktop banner preview"/>}</div>
                  <div className="field"><label>Mobile Banner — Direct Photo Upload</label><input type="file" accept="image/*" onChange={(e)=>handleHomepageImageFile(e,"mobile_banner")} disabled={formLoading}/><small className="muted">Phone/mobile banner photo. URL की जरूरत नहीं।</small>{homepageAdmin.mobile_banner && <img className="admin-banner-preview mobile" src={homepageAdmin.mobile_banner} alt="Mobile banner preview"/>}</div>
                </div>
                <div className="admin-control-grid">
                  <label className="checkbox-row"><input type="checkbox" checked={homepageAdmin.show_banner !== false} onChange={(e)=>setHomepageAdmin(v=>({...v,show_banner:e.target.checked}))}/> Show big homepage banner</label>
                  <button type="button" className="danger" onClick={()=>setHomepageAdmin(v=>({...v,desktop_banner:"",mobile_banner:"",offer_image:""}))}>Remove Banner Images</button>
                </div>
                <div className="section-divider"><strong>Premium Banner Carousel</strong></div>
                <p className="muted">Manage at least four promotional slides. Changes are saved with Homepage settings.</p>
                {(homepageAdmin.banners || []).map((banner, index) => (
                  <div className="admin-card banner-editor" key={banner.id || index}>
                    <div className="banner-editor-head"><strong>Slide {index + 1}</strong><label className="checkbox-row"><input type="checkbox" checked={banner.active !== false} onChange={(e) => updateAdminBanner(index, { active: e.target.checked })}/> Active</label><button type="button" className="danger" disabled={(homepageAdmin.banners || []).length <= 4} title={(homepageAdmin.banners || []).length <= 4 ? "Keep at least four banners" : "Delete banner"} onClick={() => setHomepageAdmin(v => ({ ...v, banners: (v.banners || []).filter((_, i) => i !== index) }))}>Delete</button></div>
                    <div className="form-grid">
                      <AdminField label="Promotional label" value={banner.label || ""} onChange={(e) => updateAdminBanner(index, { label: e.target.value })}/>
                      <AdminField label="Heading" value={banner.title || ""} onChange={(e) => updateAdminBanner(index, { title: e.target.value })}/>
                      <AdminField label="Discount / Highlight" value={banner.discount || ""} onChange={(e) => updateAdminBanner(index, { discount: e.target.value })}/>
                      <AdminField label="Button text" value={banner.button_text || ""} onChange={(e) => updateAdminBanner(index, { button_text: e.target.value })}/>
                      <AdminField label="Button destination" value={banner.link || "#catalog"} onChange={(e) => updateAdminBanner(index, { link: e.target.value })}/>
                      <div className="field"><label>Visual theme</label><select value={banner.theme || "fashion"} onChange={(e) => updateAdminBanner(index, { theme: e.target.value })}><option value="fashion">Fashion</option><option value="electronics">Electronics</option><option value="beauty">Beauty & Lifestyle</option><option value="footwear">Footwear</option></select></div>
                    </div>
                    <div className="field"><label>Description</label><textarea rows="2" value={banner.description || ""} onChange={(e) => updateAdminBanner(index, { description: e.target.value })}/></div>
                    <div className="field"><label>Banner image</label><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => handleAdminBannerImage(e, index)} disabled={formLoading}/>{banner.image && <img className="admin-banner-preview" src={banner.image} alt={`Slide ${index + 1} preview`}/>}</div>
                    <div className="banner-order-actions"><button type="button" className="secondary" disabled={index === 0} onClick={() => setHomepageAdmin(v => { const items=[...(v.banners || [])]; [items[index-1],items[index]]=[items[index],items[index-1]]; return {...v,banners:items}; })}>Move up</button><button type="button" className="secondary" disabled={index === (homepageAdmin.banners || []).length - 1} onClick={() => setHomepageAdmin(v => { const items=[...(v.banners || [])]; [items[index+1],items[index]]=[items[index],items[index+1]]; return {...v,banners:items}; })}>Move down</button></div>
                  </div>
                ))}
                <button type="button" className="secondary" disabled={(homepageAdmin.banners || []).length >= 20} onClick={() => setHomepageAdmin(v => ({ ...v, banners: [...(v.banners || []), { id: `banner-${Date.now()}`, label: "NEW COLLECTION", title: "Discover More", description: "Explore the latest picks.", discount: "SPECIAL OFFER", button_text: "Shop Now", link: "#catalog", theme: "fashion", active: true, image: "" }] }))}>+ Add Banner</button>
                <div className="section-divider"><strong>Website Logo</strong></div>
                <div className="field"><label>Upload / Replace Logo</label><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => handleHomepageImageFile(e, "logo_image")} disabled={formLoading}/>{homepageAdmin.logo_image && <img className="admin-logo-preview" src={homepageAdmin.logo_image} alt="Website logo preview"/>}<button type="button" className="secondary" onClick={() => setHomepageAdmin(v => ({...v,logo_image:""}))}>Restore text logo</button></div>
                <div className="section-divider"><strong>Offers Management</strong></div>
                <p className="muted">Create real promotions and control their visibility. Only offers you add here are shown to shoppers.</p>
                {(homepageAdmin.offers || []).map((offer, index) => <div className="admin-card offer-editor" key={offer.id || index}>
                  <div className="banner-editor-head"><strong>Offer {index + 1}</strong><label className="checkbox-row"><input type="checkbox" checked={offer.active !== false} onChange={(e) => setHomepageAdmin(v => ({...v,offers:(v.offers || []).map((item,i)=>i===index?{...item,active:e.target.checked}:item)}))}/> Visible</label><button type="button" className="danger" onClick={() => setHomepageAdmin(v => ({...v,offers:(v.offers || []).filter((_,i)=>i!==index)}))}>Delete</button></div>
                  <div className="form-grid"><AdminField label="Offer title" value={offer.title || ""} onChange={(e) => setHomepageAdmin(v => ({...v,offers:(v.offers || []).map((item,i)=>i===index?{...item,title:e.target.value}:item)}))}/><AdminField label="Discount / highlight" value={offer.discount || ""} onChange={(e) => setHomepageAdmin(v => ({...v,offers:(v.offers || []).map((item,i)=>i===index?{...item,discount:e.target.value}:item)}))}/><AdminField label="Button text" value={offer.button_text || "Explore"} onChange={(e) => setHomepageAdmin(v => ({...v,offers:(v.offers || []).map((item,i)=>i===index?{...item,button_text:e.target.value}:item)}))}/><AdminField label="Destination link" value={offer.link || "#catalog"} onChange={(e) => setHomepageAdmin(v => ({...v,offers:(v.offers || []).map((item,i)=>i===index?{...item,link:e.target.value}:item)}))}/></div>
                  <div className="field"><label>Description</label><textarea rows="2" value={offer.description || ""} onChange={(e) => setHomepageAdmin(v => ({...v,offers:(v.offers || []).map((item,i)=>i===index?{...item,description:e.target.value}:item)}))}/></div>
                  <div className="field"><label>Offer image</label><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => handleAdminOfferImage(e,index)} disabled={formLoading}/>{offer.image && <img className="admin-banner-preview" src={offer.image} alt={`Offer ${index + 1} preview`}/>}</div>
                  <div className="banner-order-actions"><button type="button" className="secondary" disabled={index===0} onClick={() => setHomepageAdmin(v => {const items=[...(v.offers||[])];[items[index-1],items[index]]=[items[index],items[index-1]];return {...v,offers:items};})}>Move up</button><button type="button" className="secondary" disabled={index===(homepageAdmin.offers||[]).length-1} onClick={() => setHomepageAdmin(v => {const items=[...(v.offers||[])];[items[index+1],items[index]]=[items[index],items[index+1]];return {...v,offers:items};})}>Move down</button></div>
                </div>)}
                <button type="button" className="secondary" disabled={(homepageAdmin.offers || []).length >= 20} onClick={() => setHomepageAdmin(v => ({...v,offers:[...(v.offers||[]),{id:`offer-${Date.now()}`,title:"New Offer",discount:"SPECIAL OFFER",description:"",button_text:"Explore",link:"#catalog",image:"",active:true}]}))}>+ Create Offer</button>
                <div className="section-divider"><strong>Homepage Sections</strong></div>
                <div className="admin-control-grid">
                  <label className="checkbox-row"><input type="checkbox" checked={homepageAdmin.show_categories !== false} onChange={(e)=>setHomepageAdmin(v=>({...v,show_categories:e.target.checked}))}/> Shop By Categories</label>
                  <label className="checkbox-row"><input type="checkbox" checked={homepageAdmin.show_deals !== false} onChange={(e)=>setHomepageAdmin(v=>({...v,show_deals:e.target.checked}))}/> Deals of the Day</label>
                  <label className="checkbox-row"><input type="checkbox" checked={homepageAdmin.show_best_selling !== false} onChange={(e)=>setHomepageAdmin(v=>({...v,show_best_selling:e.target.checked}))}/> Best Selling Products</label>
                  <label className="checkbox-row"><input type="checkbox" checked={homepageAdmin.show_trust_strip !== false} onChange={(e)=>setHomepageAdmin(v=>({...v,show_trust_strip:e.target.checked}))}/> Trust / Benefits Strip</label>
                </div>
                <AdminField label="Best Selling Section Title" name="best_selling_title" value={homepageAdmin.best_selling_title || ""} onChange={(e)=>setHomepageAdmin(v=>({...v,best_selling_title:e.target.value}))} />
                <div className="section-divider"><strong>Company / Contact</strong></div>
                <div className="form-grid">
                  <AdminField label="Company Name" value={homepageAdmin.company_name || ""} onChange={(e)=>setHomepageAdmin(v=>({...v,company_name:e.target.value}))} />
                  <AdminField label="Company Email" value={homepageAdmin.contact_email || ""} onChange={(e)=>setHomepageAdmin(v=>({...v,contact_email:e.target.value}))} />
                  <AdminField label="Telegram Link" value={homepageAdmin.telegram_url || ""} onChange={(e)=>setHomepageAdmin(v=>({...v,telegram_url:e.target.value}))} />
                </div>
                <div className="field"><label>About Company</label><textarea rows="4" value={homepageAdmin.company_about || ""} onChange={(e)=>setHomepageAdmin(v=>({...v,company_about:e.target.value}))}/></div>
                <label className="checkbox-row"><input type="checkbox" checked={Boolean(homepageAdmin.offer_enabled)} onChange={(e)=>setHomepageAdmin(v=>({...v,offer_enabled:e.target.checked}))}/> Show offer popup</label>
                <button className="primary" onClick={saveHomepageAdmin} disabled={formLoading}>Save Homepage</button>
              </div>
            </section>
          )}

          {tab === "settings" && (
            <section>
              <AdminTitle title="Website Settings & Logo" subtitle="Manage the main brand identity shown across the customer website." />
              <div className="admin-card">
                <div className="field"><label>Upload / Replace Website Logo</label><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => handleHomepageImageFile(e, "logo_image")} disabled={formLoading}/>{homepageAdmin.logo_image && <img className="admin-logo-preview" src={homepageAdmin.logo_image} alt="Website logo preview"/>}<button type="button" className="secondary" onClick={() => setHomepageAdmin(v => ({...v,logo_image:""}))}>Restore default text logo</button></div>
                <div className="form-grid"><AdminField label="Website / Company Name" value={homepageAdmin.company_name || ""} onChange={(e)=>setHomepageAdmin(v=>({...v,company_name:e.target.value}))}/><AdminField label="Support Email" value={homepageAdmin.contact_email || ""} onChange={(e)=>setHomepageAdmin(v=>({...v,contact_email:e.target.value}))}/><AdminField label="Support / Telegram Link" value={homepageAdmin.telegram_url || ""} onChange={(e)=>setHomepageAdmin(v=>({...v,telegram_url:e.target.value}))}/></div>
                <div className="field"><label>About the Store</label><textarea rows="4" value={homepageAdmin.company_about || ""} onChange={(e)=>setHomepageAdmin(v=>({...v,company_about:e.target.value}))}/></div>
                <button className="primary" onClick={saveHomepageAdmin} disabled={formLoading}>Save Website Settings</button>
              </div>
            </section>
          )}

          {tab === "reviews" && (
            <section>
              <AdminTitle title="Review Management" subtitle="Add, edit, hide or delete product reviews from one place." />
              <div className="admin-card">
                <div className="form-grid">
                  <div className="field"><label>Product</label><select value={homepageAdmin.review_product_id || ""} onChange={(e)=>setHomepageAdmin(v=>({...v,review_product_id:e.target.value}))}><option value="">Select product</option>{adminProducts.map((p)=><option key={p.id} value={p.id}>{p.name} — {p.id}</option>)}</select></div>
                  <AdminField label="Customer Name" value={homepageAdmin.review_name || ""} onChange={(e)=>setHomepageAdmin(v=>({...v,review_name:e.target.value}))} placeholder="Customer name" />
                  <AdminField label="Stars (1-5)" type="number" value={homepageAdmin.review_stars || 5} onChange={(e)=>setHomepageAdmin(v=>({...v,review_stars:Math.max(1,Math.min(5,Number(e.target.value)||5))}))} />
                </div>
                <div className="field"><label>Review Text</label><textarea rows="4" value={homepageAdmin.review_text || ""} onChange={(e)=>setHomepageAdmin(v=>({...v,review_text:e.target.value}))} placeholder="Review likho..." /></div>
                <button className="primary" onClick={()=>{
                  const review={id:`REV-${Date.now()}`,product_id:String(homepageAdmin.review_product_id||""),name:String(homepageAdmin.review_name||"Customer"),stars:Number(homepageAdmin.review_stars||5),text:String(homepageAdmin.review_text||""),active:true};
                  if(!review.product_id || !review.text.trim()){notify("Product ID and review text are required.");return;}
                  setHomepageAdmin(v=>({...v,reviews_catalog:[...(Array.isArray(v.reviews_catalog)?v.reviews_catalog:[]),review],review_product_id:"",review_name:"",review_text:"",review_stars:5}));
                  notify("Review added. Click Save Homepage to publish it.");
                }}>+ Add Review</button>
                <div className="table-wrap" style={{marginTop:16}}>
                  <table><thead><tr><th>Product ID</th><th>Name</th><th>Stars</th><th>Review</th><th>Status</th><th>Action</th></tr></thead><tbody>
                    {(homepageAdmin.reviews_catalog||[]).map((r,i)=><tr key={r.id||i}><td>{r.product_id}</td><td>{r.name}</td><td>{"★".repeat(Number(r.stars||5))}</td><td>{r.text}</td><td>{r.active===false?"Hidden":"Visible"}</td><td><button className="secondary" onClick={()=>setHomepageAdmin(v=>({...v,reviews_catalog:(v.reviews_catalog||[]).map((x,j)=>j===i?{...x,active:x.active===false}:x)}))}>{r.active===false?"Show":"Hide"}</button> <button className="danger" onClick={()=>setHomepageAdmin(v=>({...v,reviews_catalog:(v.reviews_catalog||[]).filter((_,j)=>j!==i)}))}>Delete</button></td></tr>)}
                  </tbody></table>
                </div>
                <button className="primary" style={{marginTop:14}} onClick={saveHomepageAdmin} disabled={formLoading}>Save Reviews</button>
              </div>
            </section>
          )}

          {tab === "gift-codes" && (
            <section>
              <AdminTitle title="Gift Codes" subtitle="Create and manage product discount codes." />
              <div className="admin-card">
                <form onSubmit={createGiftCode}>
                  <div className="form-grid">
                    <div className="field"><label>Gift Code</label><input value={giftForm.code} onChange={e => setGiftForm(v => ({...v, code:e.target.value.toUpperCase()}))} placeholder="WELCOME10" required /></div>
                    <div className="field"><label>Eligible Product</label><select value={giftForm.product_id} onChange={e => setGiftForm(v => ({...v, product_id:e.target.value}))} required><option value="">Select product</option>{adminProducts.map(p => <option key={p.id} value={p.id}>{p.name} · {p.id}</option>)}</select></div>
                    <div className="field"><label>Discount Type</label><select value={giftForm.discount_type} onChange={e => setGiftForm(v => ({...v, discount_type:e.target.value}))}><option value="percent">Percentage (%)</option><option value="amount">Fixed Amount (INR)</option></select></div>
                    <div className="field"><label>Discount Value</label><input type="number" min="0.01" max={giftForm.discount_type === "percent" ? 100 : undefined} step="0.01" value={giftForm.discount_value} onChange={e => setGiftForm(v => ({...v, discount_value:e.target.value}))} required /></div>
                    <div className="field"><label>Maximum Uses</label><input type="number" min="1" step="1" value={giftForm.max_uses} onChange={e => setGiftForm(v => ({...v, max_uses:e.target.value}))} required /></div>
                    <div className="field"><label>Expiry (Optional)</label><input type="datetime-local" value={giftForm.expires_at || ""} onChange={e => setGiftForm(v => ({...v, expires_at:e.target.value || null}))} /></div>
                  </div>
                  <button className="primary" type="submit" disabled={formLoading}>{formLoading ? "Creating..." : "Create Gift Code"}</button>
                </form>
              </div>
              <div className="admin-card table-wrap" style={{marginTop:16}}>
                <h3>Existing Gift Codes</h3>
                <table><thead><tr><th>Code</th><th>Product</th><th>Discount</th><th>Uses</th><th>Status</th><th>Action</th></tr></thead>
                  <tbody>{giftCodes.map(item => <tr key={item.id}><td>{item.code}</td><td>{item.product_id}</td><td>{item.discount_type === "percent" ? `${item.discount_value}%` : `INR ${item.discount_value}`}</td><td>{item.used_count} / {item.max_uses}</td><td>{item.active ? "Active" : "Disabled"}</td><td><button className="secondary" onClick={() => toggleGiftCode(item)}>{item.active ? "Disable" : "Enable"}</button></td></tr>)}{!giftCodes.length && <tr><td colSpan="6">No gift codes created yet.</td></tr>}</tbody>
                </table>
              </div>
            </section>
          )}
          {tab === "security" && (
            <section>
              <AdminTitle title="Security Log" subtitle="Recent admin login attempts. Passwords are never stored here." />
              <div className="admin-card table-wrap">
                <table><thead><tr><th>Time</th><th>Email</th><th>IP</th><th>Status</th><th>User Agent</th></tr></thead><tbody>{securityLogs.map(log=><tr key={log.id}><td>{new Date(log.created_at).toLocaleString()}</td><td>{log.email || "—"}</td><td>{log.ip_address || "—"}</td><td>{log.success ? "🟢 Success" : "🔴 Failed"}</td><td>{log.user_agent || "—"}</td></tr>)}</tbody></table></div>
            </section>
          )}

          {tab ===
            "payment" && (
            <section>
              <AdminTitle
                title="UPI Payment"
                subtitle="Change the UPI payment details shown to customers."
              />

              <div className="admin-card">
                <div className="form-grid">
                  <AdminField
                    label="UPI ID"
                    value={
                      payment.upi_id
                    }
                    onChange={(event) =>
                      setPayment(
                        (current) => ({
                          ...current,
                          upi_id:
                            event
                              .target
                              .value,
                        })
                      )
                    }
                    placeholder="yourname@upi"
                  />

                  <AdminField
                    label="UPI Name"
                    value={
                      payment.upi_name
                    }
                    onChange={(event) =>
                      setPayment(
                        (current) => ({
                          ...current,
                          upi_name:
                            event
                              .target
                              .value,
                        })
                      )
                    }
                    placeholder="Your Store Name"
                  />
                </div>

                <div className="field">
                  <label>
                    QR Image URL
                  </label>

                  <input
                    value={
                      payment.qr_image
                    }
                    onChange={(
                      event
                    ) =>
                      setPayment(
                        (current) => ({
                          ...current,
                          qr_image:
                            event
                              .target
                              .value,
                        })
                      )
                    }
                    placeholder="Paste your UPI QR image URL"
                  />
                </div>

                <div className="field">
                  <label>
                    Payment Instructions
                  </label>

                  <textarea
                    rows="5"
                    value={
                      payment.instructions
                    }
                    onChange={(
                      event
                    ) =>
                      setPayment(
                        (current) => ({
                          ...current,
                          instructions:
                            event
                              .target
                              .value,
                        })
                      )
                    }
                    placeholder="Tell customers how to pay and submit UTR."
                  />
                </div>

                <label className="checkbox">
                  <input
                    type="checkbox"
                    checked={
                      payment.enabled
                    }
                    onChange={(
                      event
                    ) =>
                      setPayment(
                        (current) => ({
                          ...current,
                          enabled:
                            event
                              .target
                              .checked,
                        })
                      )
                    }
                  />

                  Enable UPI payments
                </label>

                <button
                  className="primary"
                  disabled={
                    formLoading
                  }
                  onClick={
                    changePayment
                  }
                >
                  {formLoading
                    ? "Saving..."
                    : "Save UPI Settings"}
                </button>
              </div>

              <div className="admin-card">
                <h2>
                  Current UPI
                </h2>

                <div className="upi-preview">
                  <strong>
                    {
                      payment.upi_id
                    }
                  </strong>

                  <span>
                    {
                      payment.upi_name
                    }
                  </span>

                  <span className="auto-qr-badge">Automatic QR enabled</span>
                </div>
              </div>
            </section>
          )}
        </main>
      </div>
    </div>
  );
}

function AdminTitle({
  title,
  subtitle,
}) {
  return (
    <div className="admin-title">
      <h1>{title}</h1>
      <p>{subtitle}</p>
    </div>
  );
}

function Stat({
  label,
  value,
}) {
  return (
    <div className="stat">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function AdminField({
  label,
  name,
  value,
  onChange,
  type = "text",
  placeholder = "",
  required = false,
  step,
}) {
  return (
    <div className="field">
      <label>{label}</label>

      <input
        name={name}
        type={type}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        required={required}
        step={step}
      />
    </div>
  );
}

function emptyProduct() {
  return {
    name: "",
    sku: "",
    slug: "",
    category: "",
    gender: "",
    subcategory: "",
    price: "",
    mrp: "",
    stock: 0,
    sizes: [],
    colors: [],
    variants: [],
    specifications: [],
    manufacturer_info: "",
    warranty: "",
    rating: 0,
    reviews: 0,
    description: "",
    images: [],
    active: true,
    trending: false,
    best_selling: false,
    new_arrival: false,
    featured: false,
  };
}

/* =====================================================
   STORE CSS
   ===================================================== */

const STORE_CSS = `
* { box-sizing: border-box; }

:root {
  --primary: #8f1420;
  --primary-2: #b42332;
  --primary-dark: #4a080e;
  --accent: #d83b4a;
  --green: #16a34a;
  --ink: #111827;
  --muted: #6b7280;
  --line: #e5e7eb;
  --shadow-sm: 0 4px 18px rgba(17,24,39,.06);
  --shadow-md: 0 14px 38px rgba(17,24,39,.10);
  --shadow-lg: 0 28px 70px rgba(17,24,39,.16);
}

html { scroll-behavior: smooth; }

body {
  margin: 0;
  font-family: Inter, Arial, Helvetica, sans-serif;
  background:
    radial-gradient(circle at 10% 0%, rgba(143,20,32,.07), transparent 25%),
    radial-gradient(circle at 90% 12%, rgba(236,72,153,.05), transparent 22%),
    #f8fafc;
  color: var(--ink);
}

button, input, select, textarea { font: inherit; }
button { cursor: pointer; }
button:disabled { opacity: .55; cursor: not-allowed; }

.topbar {
  background: linear-gradient(90deg, #210609, #7b101d 48%, #a51e2b);
  color: #fff;
  text-align: center;
  padding: 9px 15px;
  font-size: 12px;
  font-weight: 850;
  letter-spacing: .15px;
  box-shadow: 0 2px 12px rgba(76,29,149,.22);
}

.header {
  position: sticky;
  top: 0;
  z-index: 50;
  background: rgba(255,255,255,.94);
  border-bottom: 1px solid rgba(229,231,235,.8);
  backdrop-filter: blur(18px);
  box-shadow: 0 5px 24px rgba(17,24,39,.045);
}

.header-inner {
  max-width: 1380px;
  min-height: 76px;
  margin: auto;
  padding: 12px 20px;
  display: flex;
  align-items: center;
  gap: 16px;
}

.logo {
  border: 0;
  background: linear-gradient(135deg, #5b21b6, #b42332);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  font-size: 28px;
  font-weight: 950;
  letter-spacing: -1.7px;
  white-space: nowrap;
}

.search { flex: 1; position: relative; }

.search input {
  width: 100%;
  height: 48px;
  border: 1px solid #ddd6fe;
  border-radius: 15px;
  padding: 0 18px;
  outline: none;
  background: #fff;
  color: var(--ink);
  transition: .2s ease;
}

.search input:focus,
.field input:focus,
.field textarea:focus {
  border-color: var(--primary-2);
  box-shadow: 0 0 0 4px rgba(143,20,32,.12);
}

.header-actions { display: flex; gap: 8px; }

.header-button,
.secondary {
  border: 1px solid #ddd6fe;
  background: #fff;
  color: #5b21b6;
  border-radius: 12px;
  padding: 10px 14px;
  font-weight: 850;
  transition: .2s ease;
}

.header-button:hover,
.secondary:hover {
  transform: translateY(-1px);
  border-color: #e5b9be;
  box-shadow: var(--shadow-sm);
}

.hero {
  max-width: 1380px;
  margin: auto;
  padding: 24px 20px 8px;
}

.hero-card {
  min-height: 350px;
  border-radius: 30px;
  padding: 48px;
  color: #fff;
  display: flex;
  align-items: center;
  position: relative;
  overflow: hidden;
  background:
    radial-gradient(circle at 82% 18%, rgba(255,255,255,.24), transparent 25%),
    radial-gradient(circle at 70% 100%, rgba(236,72,153,.32), transparent 35%),
    linear-gradient(120deg, #170407 0%, #64101a 48%, #a51e2b 100%);
  box-shadow: 0 22px 55px rgba(91,33,182,.25);
}

.hero-card::before {
  content: "";
  position: absolute;
  width: 300px;
  height: 300px;
  right: -90px;
  bottom: -150px;
  border-radius: 50%;
  border: 55px solid rgba(255,255,255,.08);
}

.hero-card > div { position: relative; z-index: 1; }

.hero-card h1 {
  margin: 0 0 16px;
  font-size: clamp(36px, 5vw, 64px);
  line-height: .98;
  letter-spacing: -3px;
  max-width: 760px;
}

.hero-card p {
  max-width: 680px;
  color: #f8e8ea;
  line-height: 1.7;
  font-size: 16px;
  margin: 0 0 22px;
}

.hero-button {
  border: 0;
  background: linear-gradient(135deg, #fff, #fdf4ff);
  color: #5b21b6;
  padding: 13px 23px;
  border-radius: 13px;
  font-weight: 950;
  box-shadow: 0 9px 25px rgba(0,0,0,.14);
  transition: .2s ease;
}

.hero-button:hover {
  transform: translateY(-2px);
  box-shadow: 0 13px 30px rgba(0,0,0,.18);
}

.content {
  max-width: 1380px;
  margin: auto;
  padding: 25px 20px 60px;
}

.section-title,
.toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 15px;
}

.section-title { margin-bottom: 16px; }

.section-title h2 {
  margin: 0;
  font-size: 27px;
  letter-spacing: -.7px;
}

.result-count,
.muted {
  color: var(--muted);
  font-size: 13px;
  font-weight: 750;
}

.categories {
  display: flex;
  gap: 9px;
  overflow-x: auto;
  padding: 3px 2px 16px;
  scrollbar-width: none;
}

.categories::-webkit-scrollbar,
.product-slider::-webkit-scrollbar { display: none; }

.category {
  flex: 0 0 auto;
  border: 1px solid #e5e7eb;
  background: rgba(255,255,255,.95);
  color: #374151;
  border-radius: 999px;
  padding: 10px 17px;
  font-weight: 850;
  box-shadow: 0 3px 12px rgba(17,24,39,.04);
  transition: .2s ease;
}

.category:hover { transform: translateY(-1px); border-color: #e5b9be; }

.category.active {
  background: linear-gradient(135deg, #8f1420, #b42332);
  color: #fff;
  border-color: transparent;
  box-shadow: 0 8px 20px rgba(143,20,32,.22);
}

.toolbar { margin: 8px 0 18px; }

.sort {
  height: 42px;
  border: 1px solid #ddd6fe;
  border-radius: 11px;
  padding: 0 13px;
  background: #fff;
  outline: none;
}

.grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0,1fr));
  gap: 18px;
}

.card {
  background: #fff;
  border: 1px solid rgba(229,231,235,.9);
  border-radius: 20px;
  overflow: hidden;
  box-shadow: var(--shadow-sm);
  transition: transform .22s ease, box-shadow .22s ease, border-color .22s ease;
}

.card:hover {
  transform: translateY(-5px);
  box-shadow: var(--shadow-md);
  border-color: #ddd6fe;
}

.image-wrap {
  position: relative;
  aspect-ratio: 1;
  background: linear-gradient(135deg,#f8fafc,#f1f5f9);
  overflow: hidden;
}

.image-wrap img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  transition: transform .45s ease;
}

.card:hover .image-wrap img { transform: scale(1.045); }

.discount {
  position: absolute;
  top: 11px;
  left: 11px;
  background: linear-gradient(135deg,#16a34a,#22c55e);
  color: #fff;
  border-radius: 8px;
  padding: 6px 8px;
  font-size: 11px;
  font-weight: 950;
  box-shadow: 0 5px 13px rgba(22,163,74,.2);
}

.heart {
  position: absolute;
  top: 10px;
  right: 10px;
  width: 39px;
  height: 39px;
  border: 1px solid rgba(229,231,235,.9);
  border-radius: 50%;
  background: rgba(255,255,255,.94);
  color: #4b5563;
  font-size: 20px;
  box-shadow: 0 5px 16px rgba(17,24,39,.1);
  transition: .2s ease;
}

.heart:hover { transform: scale(1.08); color: #b42332; }

.card-body { padding: 14px; }

.category-label {
  color: #a51e2b;
  text-transform: uppercase;
  letter-spacing: .65px;
  font-size: 10px;
  font-weight: 950;
}

.product-name {
  margin: 7px 0;
  font-size: 15px;
  line-height: 1.4;
  font-weight: 850;
  min-height: 42px;
}

.rating {
  color: #b45309;
  font-size: 12px;
  font-weight: 800;
  margin-bottom: 8px;
}

.price-line {
  display: flex;
  align-items: baseline;
  gap: 7px;
  margin-bottom: 5px;
}

.price { font-size: 21px; font-weight: 950; }

.mrp { color: #9ca3af; text-decoration: line-through; font-size: 12px; }

.stock-small {
  color: #16a34a;
  font-size: 12px;
  font-weight: 850;
  margin-bottom: 11px;
}

.actions,
.detail-buy {
  display: grid;
  grid-template-columns: 1.15fr .85fr;
  gap: 8px;
}

.primary {
  min-height: 42px;
  border-radius: 11px;
  background: linear-gradient(135deg,#8f1420,#8f1420);
  color: #fff;
  border: 1px solid transparent;
  font-weight: 900;
  padding: 10px 13px;
  box-shadow: 0 7px 18px rgba(143,20,32,.2);
  transition: .2s ease;
}

.primary:hover {
  transform: translateY(-1px);
  box-shadow: 0 10px 22px rgba(143,20,32,.28);
}

.full { width: 100%; margin-top: 12px; }

.pagination {
  display: flex;
  justify-content: center;
  gap: 7px;
  margin-top: 32px;
}

.page-button {
  min-width: 40px;
  height: 40px;
  border: 1px solid #e5e7eb;
  background: #fff;
  border-radius: 11px;
  font-weight: 850;
}

.page-button.active {
  color: #fff;
  background: linear-gradient(135deg,#8f1420,#b42332);
  border-color: transparent;
}

.modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 100;
  background: rgba(15,23,42,.68);
  backdrop-filter: blur(5px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}

.modal {
  width: min(940px,100%);
  max-height: 94vh;
  overflow: auto;
  background: #fff;
  border: 1px solid rgba(255,255,255,.8);
  border-radius: 24px;
  box-shadow: var(--shadow-lg);
}

.small-modal { width: min(540px,100%); }

.modal-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 20px 22px;
  border-bottom: 1px solid #eee;
  position: sticky;
  top: 0;
  z-index: 2;
  background: rgba(255,255,255,.95);
  backdrop-filter: blur(12px);
}

.modal-header h2 { margin: 0; letter-spacing: -.5px; }

.close {
  width: 38px;
  height: 38px;
  border: 1px solid #e5e7eb;
  background: #f8fafc;
  border-radius: 50%;
  font-size: 21px;
}

.modal-content { padding: 22px; }

.detail {
  display: grid;
  grid-template-columns: 1.05fr .95fr;
  gap: 26px;
}

.gallery-main {
  aspect-ratio: 1;
  border-radius: 18px;
  overflow: hidden;
  background: #f1f5f9;
  box-shadow: var(--shadow-sm);
}

.gallery-main img { width:100%; height:100%; object-fit:cover; }

.thumbnails {
  display: grid;
  grid-template-columns: repeat(4,1fr);
  gap: 8px;
  margin-top: 10px;
}

.thumbnail {
  aspect-ratio: 1;
  padding: 0;
  border: 2px solid transparent;
  border-radius: 10px;
  overflow: hidden;
  background: #f1f5f9;
}

.thumbnail.active { border-color: #b42332; }
.thumbnail img { width:100%; height:100%; object-fit:cover; }

.detail-info h2 {
  font-size: 30px;
  line-height: 1.18;
  margin-top: 0;
  letter-spacing: -.8px;
}

.size-picker { margin: 18px 0; }
.size-picker-title { font-weight: 950; margin-bottom: 9px; }
.size-options { display:flex; flex-wrap:wrap; gap:8px; }

.size-option {
  min-width: 56px;
  min-height: 43px;
  padding: 7px 12px;
  border: 1px solid #d1d5db;
  background: #fff;
  border-radius: 11px;
  font-weight: 900;
}

.size-option.active {
  background: linear-gradient(135deg,#8f1420,#8f1420);
  color: #fff;
  border-color: transparent;
  box-shadow: 0 6px 15px rgba(143,20,32,.2);
}

.size-option:disabled { opacity:.42; cursor:not-allowed; }
.size-option small { display:block; font-size:10px; margin-top:2px; }
.cart-size { display:block; margin-top:3px; color:#6b7280; }

.description { color:#5f6672; line-height:1.75; white-space:pre-line; }
.stock-detail { color:#16a34a; font-weight:850; }

.field { margin-bottom:14px; }
.field label { display:block; margin-bottom:6px; font-size:13px; font-weight:900; }

.field input,
.field textarea {
  width:100%;
  border:1px solid #d1d5db;
  border-radius:11px;
  padding:11px 12px;
  outline:none;
  background:#fff;
}

.field input { height:46px; }

.cart-items { display:grid; gap:10px; }

.cart-item {
  display:grid;
  grid-template-columns:70px 1fr auto;
  gap:11px;
  align-items:center;
  padding:10px;
  border:1px solid #e5e7eb;
  border-radius:13px;
  background:#fff;
  box-shadow:0 3px 12px rgba(17,24,39,.035);
}

.cart-item img { width:70px; height:70px; object-fit:cover; border-radius:10px; }
.cart-item h4 { margin:0 0 5px; }

.qty { display:flex; align-items:center; gap:7px; margin-top:6px; }

.qty button {
  width:30px;
  height:30px;
  border:1px solid #d1d5db;
  background:#fff;
  border-radius:8px;
}

.summary { border-top:1px solid #e5e7eb; margin-top:17px; padding-top:15px; }
.summary-row { display:flex; justify-content:space-between; margin-bottom:9px; }
.total-row { border-top:1px solid #e5e7eb; padding-top:13px; font-size:20px; font-weight:950; }

.notice {
  position:fixed;
  z-index:300;
  left:50%;
  bottom:20px;
  transform:translateX(-50%);
  background:#111827;
  color:#fff;
  padding:12px 18px;
  border-radius:999px;
  box-shadow:0 12px 35px rgba(0,0,0,.25);
  max-width:calc(100% - 24px);
  text-align:center;
}

.notice.static { position:static; transform:none; margin-top:15px; }

.empty {
  padding:48px 20px;
  text-align:center;
  color:#6b7280;
  background:#fff;
  border:1px dashed #cbd5e1;
  border-radius:18px;
}

.footer {
  background:
    radial-gradient(circle at 20% 0%, rgba(143,20,32,.25), transparent 30%),
    linear-gradient(135deg,#111827,#1f1235);
  color:#cbd5e1;
  padding:46px 18px;
  text-align:center;
}

.admin-link { background:transparent; border:0; color:#e5b9be; font-weight:850; }

.login-info,
.upi-box {
  background:linear-gradient(135deg,#fff5f6,#fdf4ff);
  color:#5b21b6;
  padding:14px;
  border:1px solid #f8e8ea;
  border-radius:12px;
  margin-bottom:16px;
}

.upi-id { font-size:22px; font-weight:950; word-break:break-all; }

.qr {
  width:min(300px,100%);
  aspect-ratio:1/1;
  display:block;
  margin:12px auto;
  border-radius:17px;
  background:#fff;
  padding:10px;
  border:1px solid #e5e7eb;
  box-shadow:var(--shadow-sm);
}

.payment-subtitle { margin:4px 0 10px; color:#6b7280; }

.qr-card {
  text-align:center;
  background:#fff;
  border:1px solid #e5e7eb;
  border-radius:18px;
  padding:13px;
  color:#111827;
}

.qr-card strong { display:block; font-size:20px; }
.qr-card span { display:block; color:#6b7280; font-size:13px; margin-top:3px; }
.upi-id-wrap { margin-top:12px; }
.upi-id-wrap > span { display:block; font-size:12px; color:#6b7280; margin-bottom:4px; }
.upi-name { margin:6px 0 12px; font-weight:850; }
.upi-apps-title { font-weight:950; color:#111827; margin:14px 0 9px; }

.upi-app-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:9px; }

.upi-app-button {
  min-height:58px;
  display:flex;
  align-items:center;
  gap:9px;
  padding:8px 10px;
  border:1px solid #e5e7eb;
  border-radius:13px;
  background:#fff;
  color:#111827;
  font-weight:850;
  cursor:pointer;
  text-align:left;
  transition:.18s ease;
}

.upi-app-button:hover { border-color:#c45b65; transform:translateY(-1px); box-shadow:var(--shadow-sm); }

.upi-logo {
  width:36px;
  height:36px;
  border-radius:10px;
  display:inline-flex;
  align-items:center;
  justify-content:center;
  flex:0 0 36px;
  font-weight:950;
  font-size:11px;
  background:#f3f4f6;
  overflow:hidden;
}

.upi-logo img { width:25px; height:25px; display:block; }
.other-logo { background:#eef2ff; color:#4f46e5; font-size:11px; }

.admin-note {
  margin:14px 0;
  padding:12px 14px;
  border-radius:12px;
  background:linear-gradient(135deg,#fff5f6,#fdf2f8);
  color:#5b21b6;
  border:1px solid #f8e8ea;
}

.admin-note p { margin:4px 0 0; font-size:13px; }
.auto-qr-badge { display:inline-block; margin-top:10px; padding:6px 9px; border-radius:999px; background:#ecfdf5; color:#047857; font-size:12px; font-weight:850; }

.category-icon { font-size:20px; display:inline-block; margin-right:5px; }

.offer-overlay {
  position:fixed;
  inset:0;
  background:rgba(15,23,42,.72);
  backdrop-filter:blur(6px);
  display:flex;
  align-items:center;
  justify-content:center;
  padding:20px;
  z-index:9999;
}

.offer-popup {
  width:min(560px,100%);
  background:#fff;
  border-radius:26px;
  overflow:hidden;
  box-shadow:var(--shadow-lg);
  position:relative;
}

.offer-popup img { width:100%; max-height:260px; object-fit:cover; }
.offer-body { padding:30px; }
.offer-body h2 { margin:8px 0; font-size:30px; letter-spacing:-.8px; }
.offer-body p { color:#666; line-height:1.65; }

.offer-close {
  position:absolute;
  right:13px;
  top:13px;
  width:39px;
  height:39px;
  border:1px solid #e5e7eb;
  border-radius:50%;
  background:rgba(255,255,255,.95);
  font-size:26px;
  cursor:pointer;
  box-shadow:0 5px 16px rgba(0,0,0,.12);
}

.offer-badge { font-size:11px; font-weight:950; letter-spacing:.14em; color:#a51e2b; }

.slider-section { max-width:1380px; margin:28px auto; padding:0 20px; }

.product-slider {
  display:flex;
  gap:16px;
  overflow-x:auto;
  padding:4px 2px 15px;
  scroll-snap-type:x mandatory;
  scrollbar-width:none;
}

.mini-card {
  min-width:225px;
  max-width:225px;
  background:#fff;
  border:1px solid #e5e7eb;
  border-radius:19px;
  overflow:hidden;
  box-shadow:var(--shadow-sm);
  scroll-snap-align:start;
  cursor:pointer;
  transition:.22s ease;
}

.mini-card:hover { transform:translateY(-4px); box-shadow:var(--shadow-md); }
.mini-card img { width:100%; height:195px; object-fit:cover; display:block; }
.mini-card-body { padding:13px; display:grid; gap:7px; }
.mini-card-body strong { font-size:14px; line-height:1.35; }
.mini-card-body span { color:#666; font-size:13px; }
.mini-card-body b { font-size:18px; }

.checkbox-group { display:flex; flex-wrap:wrap; gap:12px; margin:14px 0; }
.checkbox-row { display:flex; align-items:center; gap:8px; }

.table-wrap { overflow:auto; }
.table-wrap table { width:100%; border-collapse:collapse; }
.table-wrap th,.table-wrap td { padding:10px; border-bottom:1px solid #eee; text-align:left; font-size:13px; }

@media(max-width:1050px) {
  .grid { grid-template-columns:repeat(3,minmax(0,1fr)); }
}

@media(max-width:760px) {
  .header-inner { flex-wrap:wrap; }
  .search { order:3; flex-basis:100%; }
  .hero-card { min-height:320px; padding:34px 25px; }
  .grid { grid-template-columns:repeat(2,minmax(0,1fr)); gap:11px; }
  .detail { grid-template-columns:1fr; }
  .toolbar { align-items:flex-start; flex-direction:column; }
  .actions,.detail-buy { display:grid; grid-template-columns:1fr 1fr; }
  .section-title h2 { font-size:23px; }
}

@media(max-width:460px) {
  .topbar { font-size:10px; padding:8px 9px; }
  .header-inner { padding:9px 12px; gap:9px; }
  .logo { font-size:23px; }
  .header-actions { width:100%; }
  .header-button { flex:1; }
  .hero,.content,.slider-section { padding-left:12px; padding-right:12px; }
  .hero-card { border-radius:23px; padding:28px 21px; min-height:300px; }
  .hero-card h1 { font-size:35px; letter-spacing:-2px; }
  .hero-card p { font-size:14px; }
  .grid { gap:9px; }
  .card { border-radius:15px; }
  .card-body { padding:10px; }
  .product-name { font-size:13px; min-height:38px; }
  .price { font-size:18px; }
  .actions,.detail-buy { display:grid; grid-template-columns:1fr; }
  .cart-item { grid-template-columns:58px 1fr; }
  .cart-item img { width:58px; height:58px; }
  .upi-app-grid { grid-template-columns:1fr; }
}

/* =====================================================
   PREMIUM HOMEPAGE OVERRIDES
   ===================================================== */
.topbar {
  min-height: 38px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  position: relative;
}
.topbar-button {
  border: 0;
  border-radius: 999px;
  padding: 6px 15px;
  margin-left: 9px;
  background: #fff;
  color: #5b21b6;
  font-weight: 950;
  font-size: 11px;
  box-shadow: 0 5px 16px rgba(0,0,0,.16);
}
.header {
  background: rgba(255,255,255,.98);
}
.header-inner {
  min-height: 72px;
  max-width: 1440px;
  padding: 10px 28px;
}
.logo {
  display:flex;
  align-items:center;
  gap:7px;
  font-size: 25px;
  letter-spacing: -.9px;
}
.logo-mark {
  display:grid;
  place-items:center;
  width:38px;
  height:38px;
  border-radius:10px;
  background:linear-gradient(135deg,#a51e2b,#d83b4a);
  color:#fff;
  font-size:23px;
  box-shadow:0 7px 18px rgba(143,20,32,.25);
}
.logo span:last-child:not(.india-mark) { display:flex; flex-direction:column; }
.logo small {
  display:block;
  font-size:8px;
  letter-spacing:2px;
  margin-top:-2px;
  color:#b42332;
}
.india-mark { margin-left:3px; font-size:19px; }
.search {
  max-width: 600px;
}
.search input {
  height: 50px;
  padding-right: 50px;
  border-radius: 13px;
  background:#fafafa;
  border-color:#e5e7eb;
}
.search-icon {
  position:absolute;
  right:6px;
  top:5px;
  width:40px;
  height:40px;
  border-radius:10px;
  display:grid;
  place-items:center;
  background:linear-gradient(135deg,#8f1420,#8f1420);
  color:#fff;
  font-size:24px;
  font-weight:900;
}
.header-actions {
  gap:4px;
  margin-left:auto;
}
.header-button {
  border:0;
  background:transparent;
  color:#312e81;
  min-width:65px;
  padding:6px 7px;
  display:flex;
  flex-direction:column;
  align-items:center;
  gap:2px;
  border-radius:12px;
}
.header-button > span { font-size:21px; line-height:1; color:#a51e2b; }
.header-button small { font-size:10px; font-weight:900; color:#1f2937; white-space:nowrap; }
.header-button:hover { background:#fff5f6; transform:none; box-shadow:none; }
.main-nav {
  max-width:1440px;
  margin:auto;
  padding:0 28px 11px;
  display:flex;
  align-items:center;
  gap:7px;
  overflow-x:auto;
  scrollbar-width:none;
}
.main-nav::-webkit-scrollbar { display:none; }
.main-nav button { white-space:nowrap; }
.all-categories {
  border:0;
  border-radius:10px;
  background:linear-gradient(135deg,#5b21b6,#a51e2b);
  color:#fff;
  padding:10px 17px;
  font-size:12px;
  font-weight:950;
  box-shadow:0 7px 18px rgba(91,33,182,.2);
}
.nav-link {
  border:0;
  background:transparent;
  padding:10px 13px;
  color:#374151;
  font-size:12px;
  font-weight:850;
  position:relative;
}
.nav-link:hover { color:#8f1420; }
.nav-link.active { color:#8f1420; }
.nav-link.active::after {
  content:"";
  position:absolute;
  left:13px;
  right:13px;
  bottom:2px;
  height:2px;
  border-radius:3px;
  background:#a51e2b;
}
.nav-link.hot em {
  font-style:normal;
  font-size:8px;
  background:#d83b4a;
  color:#fff;
  border-radius:5px;
  padding:2px 4px;
  margin-left:3px;
}
.hero {
  max-width:1440px;
  padding:15px 28px 8px;
}
.hero-card {
  min-height:330px;
  border-radius:22px;
  padding:42px 48px;
  background:
    radial-gradient(circle at 82% 20%,rgba(255,180,70,.32),transparent 18%),
    radial-gradient(circle at 15% 75%,rgba(255,85,120,.18),transparent 25%),
    linear-gradient(115deg,#250052 0%,#5b0aa8 48%,#df2678 100%);
  box-shadow:0 18px 45px rgba(91,33,182,.22);
}
.hero-copy {
  width:57%;
  position:relative;
  z-index:2;
}
.hero-kicker {
  display:inline-block;
  background:linear-gradient(90deg,#ffb000,#ff5b8a);
  color:#fff;
  padding:7px 12px;
  border-radius:999px;
  font-size:10px;
  font-weight:950;
  letter-spacing:.7px;
  margin-bottom:13px;
}
.hero-card h1 {
  font-size:clamp(36px,4.4vw,61px);
  line-height:1.01;
  letter-spacing:-2.8px;
  max-width:640px;
  text-transform:none;
  margin-bottom:13px;
}
.hero-card p {
  font-size:16px;
  max-width:590px;
  margin-bottom:20px;
}
.hero-button {
  padding:12px 19px;
  border-radius:10px;
}
.hero-art {
  position:absolute;
  right:25px;
  top:15px;
  bottom:15px;
  width:43%;
  display:grid;
  place-items:center;
  overflow:hidden;
}
.hero-art img {
  width:100%;
  height:100%;
  object-fit:contain;
  border-radius:18px;
  box-shadow:0 16px 40px rgba(0,0,0,.18);
  background:#fff;
}
.hero-discount {
  width:220px;
  height:220px;
  border-radius:50%;
  display:flex;
  flex-direction:column;
  align-items:center;
  justify-content:center;
  color:#fff;
  background:radial-gradient(circle,#ef476f 0 42%,#b40f58 43% 62%,#f8b22d 63% 68%,#9d1258 69%);
  border:8px solid #ffca57;
  box-shadow:0 0 0 12px rgba(255,202,87,.12),0 20px 45px rgba(0,0,0,.22);
  transform:rotate(5deg);
}
.hero-discount small { font-weight:900; font-size:16px; }
.hero-discount strong { font-size:68px; line-height:.9; }
.hero-discount b { font-size:29px; }
.hero-diya { position:absolute; left:15%; bottom:10%; font-size:78px; filter:drop-shadow(0 10px 15px rgba(0,0,0,.2)); }
.hero-gift { position:absolute; left:30%; bottom:6%; font-size:52px; }
.hero-spark { position:absolute; top:10%; left:12%; font-size:70px; color:#ffd166; }
.trust-strip {
  max-width:1440px;
  margin:10px auto 8px;
  padding:0 28px;
  display:grid;
  grid-template-columns:repeat(4,1fr);
}
.trust-strip > div {
  background:#fff;
  min-height:66px;
  display:grid;
  grid-template-columns:42px 1fr;
  align-content:center;
  padding:9px 18px;
  border-right:1px solid #eee;
  box-shadow:0 7px 22px rgba(17,24,39,.05);
}
.trust-strip > div:first-child { border-radius:14px 0 0 14px; }
.trust-strip > div:last-child { border-radius:0 14px 14px 0; border-right:0; }
.trust-strip span { grid-row:span 2; font-size:26px; }
.trust-strip strong { font-size:12px; }
.trust-strip small { font-size:10px; color:#6b7280; }
.home-section,.category-showcase,.deals-section {
  max-width:1440px;
  margin:0 auto;
  padding:23px 28px 8px;
}
.category-showcase-grid {
  display:grid;
  grid-template-columns:repeat(8,1fr);
  gap:13px;
}
.category-tile {
  min-height:96px;
  border:1px solid #ececf2;
  background:#fff;
  border-radius:15px;
  box-shadow:0 7px 20px rgba(17,24,39,.06);
  display:flex;
  flex-direction:column;
  align-items:center;
  justify-content:center;
  gap:7px;
  color:#1f2937;
  transition:.2s ease;
}
.category-tile span {
  width:45px;height:45px;border-radius:50%;
  display:grid;place-items:center;
  background:linear-gradient(135deg,#fff5f6,#fce7f3);
  font-size:24px;
}
.category-tile b { font-size:11px; }
.category-tile:hover { transform:translateY(-4px); border-color:#e5b9be; box-shadow:0 13px 28px rgba(143,20,32,.12); }
.text-link { border:0; background:transparent; color:#8f1420; font-weight:900; font-size:12px; }
.deals-section { padding-top:18px; }
.deal-timer {
  background:#fff7ed;
  color:#c2410c;
  border-radius:999px;
  padding:7px 11px;
  font-size:11px;
  font-weight:900;
}
.deals-grid {
  display:grid;
  grid-template-columns:repeat(5,1fr);
  gap:14px;
}
.deal-card {
  background:#fff;
  border:1px solid #eee;
  border-radius:15px;
  overflow:hidden;
  box-shadow:0 6px 20px rgba(17,24,39,.06);
  transition:.2s ease;
  cursor:pointer;
}
.deal-card:hover { transform:translateY(-4px); box-shadow:0 14px 30px rgba(17,24,39,.11); }
.deal-image { aspect-ratio:1.08; position:relative; background:#f8fafc; overflow:hidden; }
.deal-image img { width:100%;height:100%;object-fit:cover;transition:.3s; }
.deal-card:hover .deal-image img { transform:scale(1.04); }
.deal-image span {
  position:absolute;left:9px;top:9px;z-index:2;
  background:#16a34a;color:#fff;padding:5px 7px;border-radius:6px;
  font-size:9px;font-weight:950;
}
.deal-body { padding:10px 11px 13px; display:grid; gap:4px; }
.deal-body strong { font-size:12px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.deal-body span { color:#b45309; font-size:11px; font-weight:800; }
.deal-body b { font-size:16px; }
.deal-body del { color:#9ca3af; font-size:10px; margin-left:4px; }
.slider-section .section-title { margin-bottom:12px; }
.footer {
  background:linear-gradient(135deg,#160b2f,#27134f);
  color:#fff5f6;
  padding:34px max(28px,calc((100vw - 1384px)/2));
}
.footer-brand { font-size:22px; }
.footer p { color:#e5b9be; max-width:620px; line-height:1.65; }
.footer-contact { display:flex; flex-wrap:wrap; gap:12px; }
.footer-contact a { color:#fff; text-decoration:none; font-weight:800; }
.footer-links { color:#e5b9be; margin-top:18px; font-size:12px; }

/* Make the existing product catalog feel like the reference storefront. */
.content {
  max-width:1440px;
  padding-left:28px;
  padding-right:28px;
}
.grid { grid-template-columns:repeat(4,minmax(0,1fr)); }
.card { border-radius:15px; }
.primary { border-radius:9px; }
.actions,.detail-buy { grid-template-columns:1fr 1fr; }

@media(max-width:900px) {
  .header-inner { flex-wrap:wrap; }
  .logo { flex:1 0 auto; }
  .search { order:3; flex-basis:100%; max-width:none; }
  .header-actions { margin-left:0; }
  .main-nav { padding-left:14px; padding-right:14px; }
  .hero { padding-left:14px; padding-right:14px; }
  .hero-card { min-height:360px; padding:28px; }
  .hero-copy { width:100%; }
  .hero-art { opacity:.38; width:58%; right:-10px; }
  .trust-strip { padding:0 14px; grid-template-columns:repeat(2,1fr); gap:2px; }
  .trust-strip > div { border-radius:0 !important; }
  .category-showcase,.deals-section,.home-section { padding-left:14px; padding-right:14px; }
  .category-showcase-grid { grid-template-columns:repeat(4,1fr); }
  .deals-grid { grid-template-columns:repeat(2,1fr); }
}
@media(max-width:560px) {
  .topbar { padding:8px 7px; font-size:9px; flex-wrap:wrap; }
  .topbar-button { padding:5px 10px; margin-left:3px; }
  .header-inner { padding:9px 12px 7px; }
  .logo { font-size:20px; }
  .logo-mark { width:34px; height:34px; font-size:20px; }
  .india-mark { font-size:15px; }
  .header-actions { width:auto; }
  .header-button { min-width:45px; padding:4px; }
  .header-button small { font-size:8px; }
  .header-button > span { font-size:18px; }
  .wishlist-head { display:none; }
  .search input { height:46px; }
  .main-nav { padding-bottom:8px; }
  .nav-link { padding:8px 10px; font-size:10px; }
  .all-categories { padding:8px 11px; font-size:10px; }
  .hero { padding-top:10px; }
  .hero-card { min-height:335px; padding:25px 20px; border-radius:20px; }
  .hero-copy { width:100%; }
  .hero-kicker { font-size:8px; }
  .hero-card h1 { font-size:35px; letter-spacing:-1.9px; max-width:85%; }
  .hero-card p { font-size:13px; line-height:1.55; max-width:78%; }
  .hero-art { width:70%; opacity:.3; right:-70px; }
  .hero-discount { width:165px;height:165px; }
  .hero-discount strong { font-size:50px; }
  .hero-discount b { font-size:21px; }
  .trust-strip { grid-template-columns:1fr 1fr; padding:0 12px; }
  .trust-strip > div { padding:8px 9px; grid-template-columns:29px 1fr; }
  .trust-strip span { font-size:19px; }
  .trust-strip strong { font-size:9px; }
  .trust-strip small { font-size:8px; }
  .category-showcase,.deals-section,.home-section { padding-left:12px; padding-right:12px; }
  .category-showcase-grid { grid-template-columns:repeat(4,1fr); gap:7px; }
  .category-tile { min-height:78px; border-radius:11px; }
  .category-tile span { width:35px;height:35px;font-size:19px; }
  .category-tile b { font-size:9px; }
  .deals-grid { grid-template-columns:repeat(2,1fr); gap:8px; }
  .deal-body { padding:8px; }
  .deal-body strong { font-size:10px; }
  .deal-body b { font-size:14px; }
  .content { padding-left:12px; padding-right:12px; }
  .footer { padding:28px 15px; }
}

/* Final mobile-safe layout: phones always get two readable product columns. */
@media (pointer: coarse) and (hover: none) {
  html, body { overflow-x:hidden; }
  .store { width:100%; max-width:100%; overflow-x:hidden; }
  .grid { grid-template-columns:repeat(2,minmax(0,1fr)) !important; gap:10px !important; }
  .card { min-width:0; }
  .card-body { min-width:0; padding:10px; }
  .image-wrap { aspect-ratio:1 / 1; }
  .product-name { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:3; overflow:hidden; min-height:0; }
  .actions { grid-template-columns:1fr !important; }
  .category-showcase-grid, .deals-grid { display:flex; overflow-x:auto; gap:9px; scrollbar-width:none; }
  .category-showcase-grid::-webkit-scrollbar, .deals-grid::-webkit-scrollbar { display:none; }
  .category-tile, .deal-card { flex:0 0 150px; }
  .product-slider { padding-bottom:8px; }
}

/* Premium promotional carousel and admin banner controls */
.card { cursor:pointer; }
.card:focus-visible { outline:3px solid #c45b65; outline-offset:3px; }
.auth-mode-toggle { display:block; width:100%; margin-top:12px; text-align:center; }
.hero-carousel { position:relative; }
.hero-carousel .hero-card { min-height:350px; overflow:hidden; border:1px solid rgba(143,20,32,.12); background:linear-gradient(115deg,#f5edff 0%,#fff4fa 54%,#f3f0ff 100%); }
.hero-card.hero-theme-electronics { background:linear-gradient(115deg,#e8eaff 0%,#f7f3ff 55%,#e6f5ff 100%); }
.hero-card.hero-theme-beauty { background:linear-gradient(115deg,#fff0f6 0%,#fff8f2 58%,#f6edff 100%); }
.hero-card.hero-theme-footwear { background:linear-gradient(115deg,#f0f5ff 0%,#f8f2ff 55%,#fff1e8 100%); }
.hero-carousel .hero-copy { position:relative; z-index:2; width:54%; }
.hero-carousel .hero-card h1 { max-width:650px; }
.hero-carousel .hero-art { position:absolute; right:0; top:0; bottom:0; width:46%; display:grid; place-items:center; opacity:1; }
.hero-carousel .hero-art img { width:100%; height:100%; object-fit:cover !important; }
.hero-art-placeholder { width:78%; height:78%; border-radius:34px; display:flex; flex-direction:column; justify-content:center; align-items:center; gap:15px; color:#8f1420; background:radial-gradient(circle at 35% 30%,#fff 0 12%,transparent 13%),linear-gradient(135deg,rgba(255,255,255,.9),rgba(221,203,255,.7)); box-shadow:0 22px 55px rgba(91,33,182,.14); transform:rotate(-4deg); }
.hero-art-placeholder span { font-size:clamp(72px,10vw,140px); line-height:1; }
.hero-art-placeholder b { letter-spacing:.14em; font-size:clamp(11px,1.3vw,16px); }
.hero-discount-text { display:inline-block; margin:4px 0 17px; padding:8px 13px; border-radius:999px; color:#8f1420; background:rgba(255,255,255,.75); font-size:14px; letter-spacing:.06em; }
.hero-controls { display:flex; align-items:center; justify-content:center; gap:16px; padding:13px 0 0; }
.hero-controls > button { width:34px; height:34px; border:1px solid #e6dcfb; border-radius:50%; background:#fff; color:#8f1420; font-size:24px; line-height:1; }
.hero-dots { display:flex; align-items:center; gap:8px; }
.hero-dots button { width:8px; height:8px; padding:0; border:0; border-radius:99px; background:#d8c8f5; transition:width .2s ease; }
.hero-dots button.active { width:24px; background:#a51e2b; }
.site-logo-image { display:block; width:auto; max-width:190px; max-height:48px; object-fit:contain; }
.banner-editor { margin:14px 0; padding:16px; border:1px solid #e9e2f6; border-radius:16px; background:#fcfbff; }
.banner-editor-head,.banner-order-actions { display:flex; align-items:center; gap:10px; flex-wrap:wrap; margin-bottom:12px; }
.banner-editor-head .checkbox-row { margin-left:auto; }
.admin-logo-preview { display:block; max-width:220px; max-height:90px; object-fit:contain; padding:12px; border:1px solid #eee; border-radius:12px; margin:10px 0; background:#fff; }
@media(max-width:767px) {
 .hero-carousel .hero-card { min-height:0; padding:22px 18px 0; display:flex; flex-direction:column; }
 .hero-carousel .hero-copy { width:100%; }
 .hero-carousel .hero-card h1 { max-width:100%; font-size:clamp(28px,8vw,40px); }
 .hero-carousel .hero-card p { max-width:100%; }
 .hero-carousel .hero-art { position:relative; inset:auto; width:100%; height:190px; margin-top:12px; }
 .hero-carousel .hero-art img { width:100%; height:100%; object-fit:contain !important; }
 .hero-art-placeholder { width:75%; height:90%; border-radius:22px; }
 .hero-art-placeholder span { font-size:76px; }
 .hero-controls { padding-top:10px; }
 .site-logo-image { max-width:132px; max-height:38px; }
 .offers-showcase-grid { grid-template-columns:1fr; }
 .offer-tile { grid-template-columns:92px minmax(0,1fr); padding:10px; }
}
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { scroll-behavior:auto !important; animation-duration:.01ms !important; animation-iteration-count:1 !important; transition-duration:.01ms !important; }
}
/* High-contrast premium carousel theme overrides */
.hero.hero-carousel .hero-track > .hero-card h1 { color:#fff; text-shadow:0 3px 22px rgba(12,8,35,.34); }
.hero.hero-carousel .hero-track > .hero-card p { color:rgba(255,255,255,.97); text-shadow:0 1px 8px rgba(12,8,35,.22); }
.hero.hero-carousel .hero-track > .hero-card .hero-kicker { color:#fff; background:rgba(255,255,255,.16); border:1px solid rgba(255,255,255,.3); }
.hero.hero-carousel .hero-track > .hero-card .hero-discount-text { color:#251044; background:#fff; box-shadow:0 8px 22px rgba(15,10,40,.16); }
.hero.hero-carousel .hero-track > .hero-card .hero-button { color:#28104d; background:#fff; border:1px solid rgba(255,255,255,.75); box-shadow:0 12px 28px rgba(10,8,35,.2); }
.hero.hero-carousel .hero-track > .hero-card.hero-theme-fashion { background:radial-gradient(circle at 78% 22%,rgba(236,72,153,.42),transparent 32%),linear-gradient(118deg,#241044 0%,#542080 55%,#8b2c83 100%); }
.hero.hero-carousel .hero-track > .hero-card.hero-theme-electronics { background:radial-gradient(circle at 78% 22%,rgba(56,189,248,.35),transparent 34%),linear-gradient(118deg,#071b3a 0%,#123b78 56%,#176b91 100%); }
.hero.hero-carousel .hero-track > .hero-card.hero-theme-beauty { background:radial-gradient(circle at 78% 22%,rgba(251,113,133,.38),transparent 34%),linear-gradient(118deg,#45122e 0%,#8a285c 56%,#b94d75 100%); }
.hero.hero-carousel .hero-track > .hero-card.hero-theme-footwear { background:radial-gradient(circle at 78% 22%,rgba(129,140,248,.4),transparent 34%),linear-gradient(118deg,#101b49 0%,#293b83 56%,#6552a5 100%); }
.hero.hero-carousel .hero-track > .hero-card > .hero-art { background:rgba(255,255,255,.10); border:1px solid rgba(255,255,255,.2); box-shadow:0 20px 55px rgba(8,8,35,.18); }


/* Carousel styles intentionally live at the END of STORE_CSS so they win over
   the legacy hero rules and the responsive safety overrides above. */
.hero.hero-carousel { max-width:1440px; margin:18px auto 10px; padding:12px 24px 8px; }
.hero.hero-carousel .hero-viewport { display:block; width:100%; overflow:hidden; border-radius:30px; }
.hero.hero-carousel .hero-track { display:flex; width:100%; transition:transform .65s cubic-bezier(.22,.75,.25,1); will-change:transform; }
.hero.hero-carousel .hero-track > .hero-card { position:relative; flex:0 0 100%; width:100%; min-width:100%; max-width:100%; min-height:390px; box-sizing:border-box; overflow:hidden; display:grid; grid-template-columns:minmax(0,1.05fr) minmax(260px,.95fr); align-items:center; gap:24px; padding:clamp(28px,4vw,58px); }
.hero.hero-carousel .hero-track > .hero-card > .hero-copy { position:relative; z-index:2; width:100%; max-width:650px; }
.hero.hero-carousel .hero-track > .hero-card > .hero-art { position:relative; inset:auto; z-index:1; width:100%; height:300px; min-width:0; min-height:0; margin:0; opacity:1; overflow:hidden; border-radius:24px; background:rgba(255,255,255,.16); }
.hero.hero-carousel .hero-track > .hero-card > .hero-art img { display:block; width:100%; height:100%; max-height:none; object-fit:contain !important; border-radius:24px; background:transparent; box-shadow:none; }
.hero.hero-carousel .hero-track > .hero-card h1 { color:#fff; text-shadow:0 2px 18px rgba(30,0,55,.2); }
.hero.hero-carousel .hero-track > .hero-card p { color:rgba(255,255,255,.94); }
.hero.hero-carousel .hero-controls { display:flex; align-items:center; justify-content:center; gap:16px; padding:14px 0 4px; }
.hero.hero-carousel .hero-controls > button { width:42px; height:42px; flex:0 0 42px; border-radius:50%; border:1px solid #e5d8fb; background:#fff; color:#6424bd; font-size:28px; line-height:1; box-shadow:0 6px 18px rgba(80,30,140,.1); }
.hero.hero-carousel .hero-dots { display:flex; align-items:center; gap:9px; }
.hero.hero-carousel .hero-dots button { width:10px; height:10px; min-width:10px; border:0; border-radius:50%; background:#d7c5f3; padding:0; }
.hero.hero-carousel .hero-dots button.active { width:30px; border-radius:99px; background:linear-gradient(90deg,#8f1420,#b42332); }
@media(max-width:700px) {
 .hero.hero-carousel { padding:10px 14px 4px; margin:10px auto; }
 .hero.hero-carousel .hero-viewport { border-radius:24px; }
 .hero.hero-carousel .hero-track > .hero-card { display:grid; grid-template-columns:minmax(0,1fr); gap:16px; min-height:0; padding:24px 22px 20px; }
 .hero.hero-carousel .hero-track > .hero-card > .hero-copy { max-width:none; }
 .hero.hero-carousel .hero-track > .hero-card h1 { font-size:clamp(30px,8vw,42px); line-height:1.04; letter-spacing:-1.4px; }
 .hero.hero-carousel .hero-track > .hero-card p { font-size:14px; margin-bottom:12px; }
 .hero.hero-carousel .hero-track > .hero-card > .hero-art { height:190px; min-height:190px; }
 .hero.hero-carousel .hero-track > .hero-card > .hero-art img { height:100%; object-fit:contain !important; }
 .hero.hero-carousel .hero-controls { padding-top:10px; }
}
@media(prefers-reduced-motion:reduce) { .hero.hero-carousel .hero-track { transition:none; } }

/* MeeshooShopping requested black + dark-red visual system and one-line strips */
:root { --primary:#8f1420; --primary-2:#b42332; --primary-dark:#4a080e; --accent:#d83b4a; }
.store { background:#f7f5f5; color:#171113; }
.topbar { background:linear-gradient(90deg,#160407,#68101a 52%,#9b1b28) !important; }
.logo { background:none; color:#8f1420; -webkit-text-fill-color:#8f1420; }
.brand-wordmark { display:inline-flex; flex-direction:column; align-items:flex-start; color:#8f1420; font-size:25px; font-weight:1000; letter-spacing:-1px; line-height:.9; white-space:nowrap; }
.brand-wordmark span { color:#211719; font-size:10px; letter-spacing:3px; margin-top:5px; }
.footer-wordmark { color:#fff !important; }
.footer-wordmark span { color:#f0c9ce !important; }
.primary,.hero-button { background:linear-gradient(135deg,#68101a,#a51e2b) !important; color:#fff !important; border-color:#8f1420 !important; }
.secondary,.header-button { border-color:#e6c9cd !important; color:#75101b !important; }
.category.active,.page-button.active { background:#8f1420 !important; border-color:#8f1420 !important; }
.hero.hero-carousel .hero-track > .hero-card { background:linear-gradient(115deg,#170407,#5e0d17 58%,#9a1b28) !important; }
.hero.hero-carousel .hero-track > .hero-card h1,.hero.hero-carousel .hero-track > .hero-card p { color:#fff !important; }
.hero.hero-carousel .hero-controls button { color:#7d111c !important; border-color:#e6c9cd !important; }
.hero.hero-carousel .hero-dots button.active { background:#8f1420 !important; }
.trust-strip { display:flex !important; flex-wrap:nowrap !important; overflow-x:auto !important; gap:0 !important; padding:0 18px 8px !important; scrollbar-width:thin; }
.trust-strip > div,.trust-strip > a { flex:0 0 auto !important; min-width:178px; min-height:68px; display:grid; grid-template-columns:34px 1fr; align-content:center; padding:9px 12px; background:#fff; border-right:1px solid #ead9dc; text-decoration:none; color:#211719; }
.trust-strip > a strong { color:#78111b; font-size:12px; }
.trust-strip > div strong { color:#211719; font-size:12px; }
.trust-strip small { color:#76696b !important; font-size:10px; }
.trust-strip span { grid-row:span 2; font-size:23px; }
.category-showcase-grid { display:flex !important; flex-wrap:nowrap !important; overflow-x:auto !important; gap:12px !important; scrollbar-width:thin; padding-bottom:10px; }
.category-tile { flex:0 0 138px !important; }
.categories { display:flex !important; flex-wrap:nowrap !important; overflow-x:auto !important; white-space:nowrap; scrollbar-width:thin; }
.categories .category { flex:0 0 auto !important; }
.product-flags-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:4px 12px; margin:12px 0; }
.customer-account { min-width:min(620px,100%); }
.account-summary { display:flex; align-items:center; gap:12px; margin-bottom:16px; }
.account-summary > div:last-child { display:grid; gap:3px; }
.account-summary small { color:#76696b; }
.account-avatar { width:58px; height:58px; border-radius:50%; object-fit:cover; border:2px solid #8f1420; }
.account-avatar-fallback { display:grid; place-items:center; background:#8f1420; color:#fff; font-size:24px; font-weight:900; }
.account-tabs { display:flex; gap:8px; border-bottom:1px solid #ead9dc; margin-bottom:14px; }
.account-tabs button { border:0; background:transparent; padding:10px 14px; color:#5f5153; font-weight:800; }
.account-tabs button.active { color:#8f1420; border-bottom:3px solid #8f1420; }
.profile-photo-preview { display:block; width:86px; height:86px; object-fit:cover; border-radius:50%; margin-top:10px; border:2px solid #8f1420; }
.customer-order-card { display:grid; grid-template-columns:1fr auto; gap:7px 12px; padding:13px; margin:10px 0; border:1px solid #ead9dc; border-radius:12px; background:#fff; }
.customer-order-card > div { display:grid; gap:3px; }
.customer-order-card small { color:#76696b; }
.order-status-pill { display:inline-flex; width:max-content; background:#f8e8ea; color:#76111b; padding:4px 8px; border-radius:99px; font-size:11px; font-weight:900; }
.logout-link { margin-top:14px; color:#8f1420 !important; }
.footer { background:linear-gradient(135deg,#100305,#2b080d 55%,#4c0c15) !important; }
@media(max-width:700px) { .trust-strip { padding-left:10px !important; padding-right:10px !important; } .trust-strip > div,.trust-strip > a { min-width:165px; } .category-tile { flex-basis:125px !important; } .product-flags-grid { grid-template-columns:1fr; } .customer-account { min-width:0; } }
`;

/* =====================================================
   ADMIN CSS
   ===================================================== */

const ADMIN_CSS = `
.admin-page {
  min-height: 100vh;
  background: #f3f4f6;
  color: #111827;
  font-family: Inter, Arial, sans-serif;
}

.admin-login {
  width: min(460px, calc(100% - 30px));
  margin: 8vh auto;
  background: white;
  border-radius: 18px;
  padding: 32px;
  box-shadow: 0 20px 60px rgba(0,0,0,.1);
}

.admin-brand {
  color: #a51e2b;
  font-size: 27px;
  font-weight: 950;
}

.admin-login h1 {
  margin-bottom: 6px;
}

.admin-login p {
  color: #6b7280;
  line-height: 1.6;
}

.admin-header {
  min-height: 70px;
  background: white;
  border-bottom: 1px solid #e5e7eb;
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 12px 22px;
}

.admin-header-actions {
  display: flex;
  gap: 8px;
}

.admin-layout {
  display: grid;
  grid-template-columns: 230px 1fr;
  min-height: calc(100vh - 70px);
}

.admin-sidebar {
  background: #111827;
  padding: 18px 12px;
}

.admin-nav {
  display: block;
  width: 100%;
  border: 0;
  background: transparent;
  color: #d1d5db;
  text-align: left;
  padding: 13px;
  border-radius: 8px;
  margin-bottom: 5px;
  font-weight: 800;
}

.admin-nav.active {
  background: #a51e2b;
  color: white;
}

.admin-main {
  padding: 25px;
  max-width: 1500px;
  width: 100%;
}

.admin-title {
  margin-bottom: 20px;
}

.admin-title h1 {
  margin: 0 0 5px;
}

.admin-title p {
  color: #6b7280;
  margin: 0;
}

.stats {
  display: grid;
  grid-template-columns:
    repeat(4, 1fr);
  gap: 15px;
  margin-bottom: 20px;
}

.stat {
  background: white;
  border-radius: 14px;
  padding: 22px;
  box-shadow: 0 3px 15px rgba(0,0,0,.04);
}

.stat span {
  color: #6b7280;
  display: block;
  font-size: 13px;
  font-weight: 800;
}

.stat strong {
  display: block;
  margin-top: 8px;
  font-size: 32px;
}

.admin-card {
  background: white;
  border-radius: 15px;
  padding: 20px;
  margin-bottom: 20px;
  box-shadow: 0 3px 15px rgba(0,0,0,.04);
}

.admin-card h2 {
  margin-top: 0;
}

.admin-message {
  background: #111827;
  color: white;
  border-radius: 9px;
  padding: 11px 14px;
  margin-bottom: 15px;
}

.form-grid {
  display: grid;
  grid-template-columns:
    repeat(2, minmax(0,1fr));
  gap: 14px;
}

.form-actions {
  display: flex;
  gap: 8px;
  margin-top: 15px;
}

.checkbox {
  display: flex;
  gap: 8px;
  align-items: center;
  font-weight: 800;
  margin: 15px 0;
}

.checkbox input {
  width: 18px;
  height: 18px;
}

.image-input-row {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 8px;
  margin-bottom: 8px;
}

.product-upload-preview {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
  gap: 10px;
  margin-top: 12px;
}

.upload-preview-card {
  border: 1px solid #ddd;
  border-radius: 10px;
  padding: 6px;
  background: #fff;
}

.upload-preview-card img {
  display: block;
  width: 100%;
  height: 130px;
  object-fit: cover;
  border-radius: 7px;
  margin-bottom: 6px;
}

.upload-preview-card .danger {
  width: 100%;
}

.image-input-row input {
  height: 44px;
  border: 1px solid #d1d5db;
  border-radius: 8px;
  padding: 0 12px;
}

.table-title {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.table-wrap {
  overflow-x: auto;
}

table {
  width: 100%;
  border-collapse: collapse;
  min-width: 800px;
}

th,
td {
  text-align: left;
  padding: 12px 10px;
  border-bottom: 1px solid #e5e7eb;
  vertical-align: middle;
}

th {
  font-size: 12px;
  text-transform: uppercase;
  color: #6b7280;
}

.product-admin {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 230px;
}

.product-admin img {
  width: 55px;
  height: 55px;
  border-radius: 8px;
  object-fit: cover;
  background: #f3f4f6;
}

.product-admin small,
td small {
  display: block;
  color: #6b7280;
  margin-top: 3px;
}

.row-actions {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}

.danger {
  border: 1px solid #fecaca;
  background: #fff;
  color: #dc2626;
  border-radius: 8px;
  padding: 9px 12px;
  font-weight: 800;
}

.badge {
  display: inline-block;
  background: #f3f4f6;
  border-radius: 999px;
  padding: 5px 8px;
  font-size: 11px;
  font-weight: 900;
}

.badge.success {
  background: #dcfce7;
  color: #166534;
}

.upi-preview {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.upi-preview strong {
  font-size: 22px;
}

.upi-preview img {
  width: 220px;
  max-width: 100%;
  margin-top: 10px;
}

.size-admin-row {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr auto;
  gap: 8px;
  margin-bottom: 8px;
}

.size-admin-row input {
  min-height: 40px;
  border: 1px solid #d1d5db;
  border-radius: 7px;
  padding: 0 10px;
}

.order-detail-text {
  white-space: normal;
  line-height: 1.45;
}

.order-items-details {
  margin-top: 6px;
  font-size: 12px;
  line-height: 1.5;
}

.upi-preview img {
  width: 220px;
  max-width: 100%;
  margin-top: 10px;
}

select {
  min-height: 38px;
  border: 1px solid #d1d5db;
  border-radius: 7px;
  padding: 0 8px;
  background: white;
}

@media(max-width:900px) {
  .admin-layout {
    grid-template-columns: 1fr;
  }

  .admin-sidebar {
    display: flex;
    overflow-x: auto;
    gap: 6px;
  }

  .admin-nav {
    white-space: nowrap;
    width: auto;
  }

  .stats {
    grid-template-columns:
      repeat(2,1fr);
  }
}

@media(max-width:600px) {
  .admin-main {
    padding: 15px;
  }

  .form-grid,
  .stats {
    grid-template-columns: 1fr;
  }

  .admin-header {
    flex-direction: column;
    align-items: flex-start;
    gap: 10px;
  }

  .image-input-row {
    grid-template-columns: 1fr;
  }

  .size-admin-row {
    grid-template-columns: 1fr;
  }
}

/* PRODUCT DETAIL / COLOR / INFO / SUGGESTION ADDITIONS */
.color-picker { margin:16px 0; }
.color-options { display:flex; gap:10px; overflow-x:auto; padding:4px 2px 8px; }
.color-option { flex:0 0 auto; width:86px; border:2px solid #e5e7eb; background:#fff; border-radius:12px; padding:6px; display:flex; flex-direction:column; gap:5px; align-items:center; font-weight:800; cursor:pointer; }
.color-option.active { border-color:#8f1420; box-shadow:0 0 0 2px rgba(143,20,32,.12); }
.color-option img,.color-dot { width:54px; height:54px; object-fit:cover; border-radius:9px; border:1px solid #e5e7eb; display:block; }
.color-option span:last-child { font-size:11px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:74px; }
.detail-info-boxes { display:grid; gap:12px; margin-top:18px; }
.detail-box { background:#fff; border:1px solid #e5e7eb; border-radius:14px; padding:16px; }
.detail-box h3 { margin:0 0 12px; font-size:17px; }
.detail-box p { margin:0; line-height:1.55; color:#4b5563; white-space:pre-wrap; }
.spec-grid { display:grid; gap:0; }
.spec-row { display:grid; grid-template-columns:38% 62%; gap:10px; padding:10px 0; border-top:1px solid #f1f5f9; }
.spec-row:first-child { border-top:0; padding-top:0; }
.spec-row span { color:#4b5563; }
.suggestions-section { margin-top:22px; padding-top:18px; border-top:1px solid #e5e7eb; }
.color-admin-card { border:1px solid #e5e7eb; border-radius:14px; padding:14px; margin:12px 0; background:#fafafa; }
.spec-admin-row { display:grid; grid-template-columns:1fr 1fr auto; gap:8px; margin:8px 0; }
@media(max-width:600px){ .spec-admin-row{grid-template-columns:1fr;} .spec-row{grid-template-columns:1fr;} }

/* PREMIUM SHOPPING ADDITIONS */
.buy-now-card, .buy-now-large { background: linear-gradient(135deg,#8f1420,#ff8a00); color:#fff; border:0; box-shadow:0 8px 20px rgba(255,77,109,.22); }
.detail-buy { display:flex; flex-direction:column; gap:10px; margin-top:18px; }
.detail-buy button { width:100%; min-height:48px; font-size:16px; font-weight:900; }
.actions { display:flex; flex-direction:column; gap:8px; }
.size-preset-bar { display:flex; flex-wrap:wrap; gap:8px; align-items:center; margin:10px 0; }
.footer-brand { font-size:20px; margin-bottom:8px; }
.footer-contact { display:flex; gap:16px; flex-wrap:wrap; justify-content:center; margin:12px 0; }
.footer-contact a { color:inherit; text-decoration:none; font-weight:800; }
.footer-links { opacity:.8; font-size:13px; }
.review-list { margin-top:18px; }
.review-card { padding:12px; margin:8px 0; border:1px solid #eee; border-radius:12px; background:#fff; }
.review-card span { color:#f59e0b; }
.review-card p { margin:6px 0 0; }
.section-divider { margin:18px 0 8px; padding-top:14px; border-top:1px solid #eee; }

.banner-upload-grid { display:grid; grid-template-columns:1fr 1fr; gap:18px; }
.admin-banner-preview { display:block; width:100%; max-height:220px; object-fit:cover; border-radius:10px; margin-top:10px; border:1px solid #e5e7eb; }
.admin-banner-preview.mobile { max-height:360px; object-fit:contain; background:#f8fafc; }
@media (max-width:767px) { .banner-upload-grid { grid-template-columns:1fr; } }

/* Final responsive safety overrides: uploaded banners are never cropped. */
.hero-art picture { display:block; width:100%; height:100%; }
.hero-art img { object-fit:contain !important; }
@media (max-width:767px) {
  .hero-card { display:flex; flex-direction:column; align-items:stretch; min-height:0; }
  .hero-copy { width:100%; }
  .hero-art { position:relative; inset:auto; width:100%; height:auto; min-height:0; opacity:1 !important; overflow:hidden; margin-top:14px; }
  .hero-art picture { height:auto; }
  .hero-art img { width:100%; height:auto; max-height:48vh; object-fit:contain !important; display:block; }
}
:root { --admin-red:#8f1420; }
.admin-page { background:#f7f5f5; color:#211719; }
.admin-header { background:#160407; color:#fff; border-color:#4b1820; }
.admin-brand { color:#a51e2b !important; }
.admin-sidebar { background:#1a0508; }
.admin-nav.active,.admin-nav:hover { background:#78111b; color:#fff; }
.admin-card,.admin-login { border-color:#ead9dc; }
.admin-card h2,.admin-title h1 { color:#321116; }
.admin-page .primary { background:linear-gradient(135deg,#68101a,#a51e2b); border-color:#8f1420; color:#fff; }
.admin-page .secondary { color:#78111b; border-color:#e6c9cd; }
.admin-page .danger { color:#8f1420; border-color:#e6c9cd; }
.admin-message { background:#5c0d17; }
.admin-page input:focus,.admin-page textarea:focus,.admin-page select:focus { border-color:#a51e2b; box-shadow:0 0 0 3px rgba(143,20,32,.12); }



`;

/* =====================================================
   ENTRY
   ===================================================== */

function RootApp() {
  if (SITE_MODE === "admin") return <AdminApp />;
  if (SITE_MODE === "customer") return <StoreApp />;
  const isAdmin = window.location.pathname === "/admin" || window.location.pathname.startsWith("/admin/");
  return isAdmin ? <AdminApp /> : <StoreApp />;
}

ReactDOM.createRoot(
  document.getElementById("root")
).render(
  <RootApp />
);
