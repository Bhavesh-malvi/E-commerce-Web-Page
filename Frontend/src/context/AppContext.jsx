import { createContext, useEffect, useRef, useState } from "react";
import API from "../Api/Api.js";
import { io } from "socket.io-client";

// eslint-disable-next-line react-refresh/only-export-components
export const AppContext = createContext();

const HOME_CACHE_KEY = "home_bootstrap_v1";

const readHomeCache = () => {
    try {
        const raw = sessionStorage.getItem(HOME_CACHE_KEY);
        return raw ? JSON.parse(raw) : null;
    } catch {
        return null;
    }
};

export const AppProvider = ({children})=>{
    const initialHomeCache = readHomeCache();

    const [open, setOpen] = useState(false);
    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(false);
    // Do NOT block guests with a full-screen preloader while home data fetches
    const [authLoading, setAuthLoading] = useState(() => Boolean(localStorage.getItem("token")));
    const [socket, setSocket] = useState(null);
    const socketRef = useRef(null);

    const [currency, setCurrency] = useState("INR");
    const [isShow, setIsShow] = useState(false);

    const [baseCategoryData, setBaseCategoryData] = useState([]);
    const [filteredData, setFilteredData] = useState([]);
    const [products, setProducts] = useState(initialHomeCache?.products || []);
    const [wishlist, setWishlist] = useState({ items: [] });
    const [cart, setCart] = useState(null);
    const [activeDeals, setActiveDeals] = useState(initialHomeCache?.activeDeals || []);
    const [activeMegaDeal, setActiveMegaDeal] = useState(initialHomeCache?.activeMegaDeal || null);
    const [categories, setCategories] = useState(initialHomeCache?.categories || []);
    const [addresses, setAddresses] = useState([]);
    const [selectedAddressID, setSelectedAddressID] = useState(localStorage.getItem("selectedAddressID") || null);
    const [activeBanners, setActiveBanners] = useState(initialHomeCache?.activeBanners || []);


    const fetchProducts = async () => {
        try {
            const data = await getAllProducts({ limit: 1000 });
            if (data.success) {
                setProducts(data.products);

            }
        } catch (error) {
            console.error("Error fetching products:", error);
        }
    };
    
    const fetchActiveDeals = async () => {
        try {
            const res = await API.get("/deal/active");
            if (res.data.success) {
                setActiveDeals(res.data.deals);

            }
        } catch (error) {
            console.error("Error fetching active deals:", error);
        }
    };

    const fetchActiveMegaDeal = async () => {
        try {
            const res = await API.get("/megadeal/active");
            if (res.data.success) {
                setActiveMegaDeal(res.data.megaDeal);

            }
        } catch (error) {
            console.error("Error fetching mega deal:", error);
        }
    };

    const fetchActiveBanners = async () => {
        try {
            const res = await API.get("/banner/active");
            if (res.data.success) {
                setActiveBanners(res.data.banners);
            }
        } catch (error) {
            console.error("Error fetching active banners:", error);
        }
    };



const getBanners = async () => {
        try {
            const res = await API.get("/banner/all");
            return res.data;
        } catch (error) {
            return error.response?.data || { success: false, message: "Failed to fetch banners" };
        }
    };

    const createBanner = async (bannerData) => {
        try {
            const res = await API.post("/banner/create", bannerData, {
                headers: {
                    "Content-Type": bannerData instanceof FormData ? "multipart/form-data" : "application/json"
                }
            });
            if (res.data.success) {
                fetchActiveBanners();
            }
            return res.data;
        } catch (error) {
            return error.response?.data || { success: false, message: "Failed to create banner" };
        }
    };

    const updateBanner = async (id, bannerData) => {
        try {
            const res = await API.put(`/banner/update/${id}`, bannerData, {
                headers: {
                    "Content-Type": bannerData instanceof FormData ? "multipart/form-data" : "application/json"
                }
            });
            if (res.data.success) {
                fetchActiveBanners();
            }
            return res.data;
        } catch (error) {
            return error.response?.data || { success: false, message: "Failed to update banner" };
        }
    };

    const deleteBanner = async (id) => {
        try {
            const res = await API.delete(`/banner/delete/${id}`);
            if (res.data.success) {
                fetchActiveBanners();
            }
            return res.data;
        } catch (error) {
            return error.response?.data || { success: false, message: "Failed to delete banner" };
        }
    };



    const newArrival = products.filter((p) => 
        p?.badges?.some(b => b.toLowerCase().includes("new arrivals")) || 
        (p?.isNew === true) ||
        (new Date(p.createdAt) > new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)) // Last 30 days
    ).sort((a, b) => new Date(b.listedAt || b.createdAt) - new Date(a.listedAt || a.createdAt)).slice(0, 20);

    const trending = products.filter((p) => 
        p?.badges?.some(b => b.toLowerCase().includes("trending")) || 
        ((Number(p.sold) || 0) >= 1) // Show if even 1 sold
    ).sort((a, b) => (Number(b.sold) || 0) - (Number(a.sold) || 0)).slice(0, 20);

    const topRated = products.filter((p) => 
        p?.badges?.some(b => b.toLowerCase().includes("top rated")) || 
        ((Number(p.ratings) || 0) >= 4 && (Number(p.numOfReviews) || 0) > 0)
    ).sort((a, b) => (Number(b.ratings) || 0) - (Number(a.ratings) || 0)).slice(0, 20);

    const dealOfTheDay = products.filter((p) => 
        p?.badges?.some(b => b.toLowerCase().includes("deal of the day"))
    );

    const newProducts = products.filter((p) => 
        p?.badges?.some(b => b.toLowerCase().includes("new products")) || 
        (p?.isNew === true)
    ).sort((a, b) => new Date(b.listedAt || b.createdAt) - new Date(a.listedAt || a.createdAt)).slice(0, 20);

    // Sidebar Best Seller (Limit 4-5 as per sidebar, but this list is general. We'll limit 20 here)
    const bestSeller = products.filter((p) => 
        p?.badges?.some(b => b.toLowerCase().includes("best sellers")) || 
        ((Number(p.sold) || 0) >= 1)
    ).sort((a, b) => (Number(b.sold) || 0) - (Number(a.sold) || 0)).slice(0, 20);


    


    const trendTypeData = [
        {
            title: "New Arrivals",
            data: newArrival
        },
        {
            title: "Trending",
            data: trending
        },
        {
            title: "Top Rated",
            data: topRated
        },
    ]


    const truncateText = (text, maxLength = 20) => {
        if (!text) return "";
        return text.length > maxLength
            ? text.slice(0, maxLength) + "..."
            : text;
    };


    const rates = {
        INR: 1,
        USD : 0.011,
    };

    const convertPrice = (price) => {
        const numeric = Number(price);
        if (!Number.isFinite(numeric)) return "0.00";
        return (numeric * (rates[currency] || 1)).toFixed(2);
    };


    const getWishlist = async () => {
      try {
        const res = await API.get("/wishlist");
        if (res.data.success) {
          setWishlist(res.data.wishlist);
        }
        return res.data;
      } catch (error) {
        return error.response?.data || { success: false };
      }
    };

    const addToWishlist = async (productId, variant = {}) => {
      try {
        const res = await API.post("/wishlist", { product: productId, variant });
        if (res.data.success) {
          setWishlist(res.data.wishlist);
        }
        return res.data;
      } catch (error) {
        return error.response?.data || { success: false };
      }
    };

    const removeFromWishlist = async (itemId) => {
      try {
        const res = await API.delete(`/wishlist/${itemId}`);
        if (res.data.success) {
          setWishlist(res.data.wishlist);
        }
        return res.data;
      } catch (error) {
        return error.response?.data || { success: false };
      }
    };

    const fetchHomeBootstrap = async () => {
        try {
            const res = await API.get("/home");
            if (res.data?.success) {
                if (Array.isArray(res.data.products)) setProducts(res.data.products);
                if (Array.isArray(res.data.activeDeals)) setActiveDeals(res.data.activeDeals);
                if (res.data.activeMegaDeal !== undefined) setActiveMegaDeal(res.data.activeMegaDeal);
                if (Array.isArray(res.data.activeBanners)) setActiveBanners(res.data.activeBanners);
                if (Array.isArray(res.data.categories)) setCategories(res.data.categories);

                try {
                    sessionStorage.setItem(HOME_CACHE_KEY, JSON.stringify({
                        products: res.data.products || [],
                        activeDeals: res.data.activeDeals || [],
                        activeMegaDeal: res.data.activeMegaDeal || null,
                        activeBanners: res.data.activeBanners || [],
                        categories: res.data.categories || []
                    }));
                } catch {
                    // ignore storage quota errors
                }
                return true;
            }
        } catch (error) {
            console.error("Bootstrap /home failed, falling back:", error);
        }
        return false;
    };

    useEffect(() => {
        const init = async () => {
             const token = localStorage.getItem("token");

             const homeTask = fetchHomeBootstrap().then(async (ok) => {
                 if (!ok) {
                     await Promise.all([
                         fetchProducts(),
                         fetchActiveDeals(),
                         fetchActiveMegaDeal(),
                         fetchActiveBanners(),
                         getCategories()
                     ]);
                 }
             });

             const authTask = token
                 ? getProfile().then(async (res) => {
                       if (res?.success && res.user) {
                           connectSocket(res.user._id || res.user.id);
                           await Promise.all([getWishlist(), getCart(), fetchAddresses()]);
                       }
                   })
                 : Promise.resolve();

             await Promise.all([homeTask, authTask]);
             setAuthLoading(false);
        };
        init();

        return () => {
            if (socketRef.current) {
                socketRef.current.disconnect();
                socketRef.current = null;
            }
        };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const connectSocket = (userId) => {
        if (!userId) return;

        if (socketRef.current) {
            socketRef.current.disconnect();
            socketRef.current = null;
        }
        
        const backendUrl = import.meta.env.VITE_BACKEND_URL || "http://localhost:5000";
        const socketUrl = backendUrl.replace(/\/api$/, "");

        const newSocket = io(socketUrl, {
            withCredentials: true,
            transports: ["websocket", "polling"]
        });

        newSocket.on("connect", () => {
            newSocket.emit("join", userId);
        });

        newSocket.on("orderStatusUpdated", () => {
            getMyOrders();
        });

        socketRef.current = newSocket;
        setSocket(newSocket);
    };

    const logout = async () => {
        try {
            await API.post("/auth/logout");
        } catch {
            // ignore network errors on logout
        }
        localStorage.removeItem("token");
        if (socketRef.current) {
            socketRef.current.disconnect();
            socketRef.current = null;
        }
        setSocket(null);
        setUser(null);
        setCart(null);
        setWishlist({ items: [] });
        setAddresses([]);
    };

    useEffect(() => {
        const timer = setTimeout(() => {
            setIsShow(true);
        }, 5000);

        return () => clearTimeout(timer);
    }, []);












const login = async (email, password) => {

  try {

    setLoading(true);

    const { data } = await API.post("/auth/login", {
      email,
      password,
    });

    localStorage.setItem("token", data.token);

    // Fetch Profile & Addresses
    await getProfile();
    await Promise.all([fetchAddresses(), getCart(), getWishlist()]);

    connectSocket(data.user?._id || data.user?.id);

    return data;

  } catch (err) {

    // 🚨 Blocked User
    if (err.response?.status === 403) {

      return {
        success: false,
        message: "Your account has been blocked. Please contact support.",
      };
    }


    // ❌ Invalid credentials / others
    return err.response?.data || {
      success: false,
      message: "Login failed",
    };

  } finally {

    setLoading(false);
  }
};








const sendOtp = async (formData) => {
  try {
    setLoading(true);
    const { data } = await API.post("/auth/send-otp", formData);
    return data;
  } catch (error) {
    return error.response?.data || { success: false, message: "Server error" };
  } finally {
    setLoading(false);
  }
};

const register = async (formData) => {

  try {

    setLoading(true);

    const { data } = await API.post("/auth/register", formData);

    if (data?.token) {

      localStorage.setItem("token", data.token);

      // Fetch Profile & Addresses
      await getProfile();
      await Promise.all([fetchAddresses(), getCart(), getWishlist()]);
      connectSocket(data.user?._id || data.user?.id);
    }

    return data;

  } catch (err) {

    return err.response?.data || {
      success: false,
      message: "Registration failed",
    };

  } finally {
    setLoading(false);
  }
};




   const getProfile = async () => {
  try {

    const { data } = await API.get("/auth/profile");

    setUser(data.user);

    return data; // ✅ IMPORTANT

  } catch {

    setUser(null);
    return null;

  } finally {

    setAuthLoading(false);
  }
};


  
  const updateProfile = async (formData) =>{
    try {
        
        setLoading(true);

        const {data} = await API.put("/auth/profile", formData,{
            headers:{
                "Content-Type": "multipart/form-data"
            }
        })

        setUser(data.user);

        return data

    } catch(error) {
        return error.response?.data || { success: false, message: "Failed to update profile" };
    }finally{
        setLoading(false);
    }
  }
  

  const forgotPassword = async(email) =>{
    try {
        
        const {data} = await API.post("/auth/forgot-password", {email});

        return data;

    } catch (error) {
        return error.response?.data || { success: false, message: "Request failed" };
    }
}



const getAllUsers = async () => {
    try {
        const {data} = await API.get("/admin/users")

        return data;
    } catch (error) {
        return error.response?.data || {
            success: false,
            message: "Failed to fetch users",
        }
    }
}



const blockUser = async (id) => {
  try {

    const { data } = await API.put(`/admin/users/block/${id}`);

    return data;

  } catch (error) {



    return error.response?.data || { success: false, message: "Failed to update user" };
  }
};


const applySeller = async (formData) => {

  try {

    const res = await API.post(
      "/seller/apply",
      formData
    );

    return res.data;

  } catch (error) {

    return error.response?.data || {
      success: false,
      message: "Request failed"
    };
  }
};


// ================= SELLER ADMIN =================

// Get all sellers
const getAllSellers = async () => {
  try {

    const res = await API.get("/admin/sellers");

    return res.data;

  } catch (error) {

    return error.response?.data || {
      success: false,
      message: "Failed to fetch sellers"
    };
  }
};


// Approve seller
const approveSeller = async (id) => {
  try {

    const res = await API.put(
      `/admin/seller/verify/${id}`
    );

    return res.data;

  } catch (error) {

    return error.response?.data || {
      success: false,
      message: "Approval failed"
    };
  }
};



// Duplicate mount useEffect removed (handled in primary init effect)









// ================= SELLER DASHBOARD =================

// Get seller dashboard stats
const getSellerDashboard = async () => {
  try {
    const res = await API.get("/seller/dashboard");
    return res.data;
  } catch (error) {
    return error.response?.data || {
      success: false,
      message: "Failed to fetch dashboard"
    };
  }
};




// Get seller's orders
const getSellerOrders = async () => {
  try {
    const res = await API.get("/order/seller");
    return res.data;
  } catch (error) {
    return error.response?.data || {
      success: false,
      message: "Failed to fetch orders"
    };
  }
};


// Update return status (Seller)
const updateReturnStatus = async (orderId, itemId, status) => {
  try {
    const res = await API.put(`/order/${orderId}/return-status`, { itemId, status });
    return res.data;
  } catch (error) {
    return error.response?.data || {
      success: false,
      message: "Failed to update return status"
    };
  }
};


// Update order status
const updateOrderStatus = async (orderId, status) => {
  try {
    const res = await API.put(`/order/${orderId}/status`, { status });
    return res.data;
  } catch (error) {
    return error.response?.data || {
      success: false,
      message: "Failed to update order status"
    };
  }
};


// Get seller profile
const getSellerProfile = async () => {
  try {
    const res = await API.get("/seller/me");
    return res.data;
  } catch (error) {
    return error.response?.data || {
      success: false,
      message: "Failed to fetch seller profile"
    };
  }
};


const updateSellerProfile = async (formData) => {
  try {
    const res = await API.put("/seller/update-profile", formData);
    return res.data;
  } catch (error) {
    return error.response?.data || {
      success: false,
      message: "Failed to update profile"
    };
  }
};


// Get all products belonging to the logged-in seller
const getSellerProducts = async (filters = {}) => {
  try {
    const queryParams = new URLSearchParams(filters).toString();
    const res = await API.get(`/product/seller-all?${queryParams}`);
    return res.data;
  } catch (error) {
    return error.response?.data || {
      success: false,
      message: "Failed to fetch seller products"
    };
  }
};

// Toggle product status
const toggleProductStatus = async (productId) => {
  try {
    const res = await API.put(`/product/${productId}/toggle`);
    return res.data;
  } catch (error) {
    return error.response?.data || {
      success: false,
      message: "Failed to toggle product status"
    };
  }
};


// Get seller analytics
const getSellerAnalytics = async (range = "month") => {
  try {
    const res = await API.get(`/seller/analytics?range=${range}`);
    return res.data;
  } catch (error) {
    return error.response?.data || {
      success: false,
      message: "Failed to fetch analytics"
    };
  }
};


// Add product
const addProduct = async (formData) => {
  try {
    const res = await API.post("/product/add", formData, {
      headers: {
        "Content-Type": "multipart/form-data"
      }
    });
    return res.data;
  } catch (error) {
    return error.response?.data || {
      success: false,
      message: "Failed to add product"
    };
  }
};


// Update product
const updateProduct = async (id, formData) => {
  try {
    const res = await API.put(`/product/update/${id}`, formData, {
      headers: {
        "Content-Type": "multipart/form-data"
      }
    });
    return res.data;
  } catch (error) {
    return error.response?.data || {
      success: false,
      message: "Failed to update product"
    };
  }
};


// Delete product
const deleteProduct = async (id) => {
  try {
    const res = await API.delete(`/product/delete/${id}`);
    return res.data;
  } catch (error) {
    return error.response?.data || {
      success: false,
      message: "Failed to delete product"
    };
  }
};


// Get all products (with filters)
const getAllProducts = async (filters = {}) => {
  try {
    const queryParams = new URLSearchParams(filters).toString();
    const res = await API.get(`/product?${queryParams}`);
    return res.data;
  } catch (error) {
    return error.response?.data || {
      success: false,
      message: "Failed to fetch products"
    };
  }
};


// Get single product
const getSingleProduct = async (id) => {
  try {
    const res = await API.get(`/product/single/${id}`);
    return res.data;
  } catch (error) {
    return error.response?.data || {
      success: false,
      message: "Failed to fetch product"
    };
  }
};

// Get unique categories
const getUniqueCategories = async () => {
  try {
    const res = await API.get("/product/categories");
    return res.data;
  } catch{
    return { success: false, categories: [] };
  }
};

// Get unique subcategories
const getUniqueSubCategories = async (category) => {
  try {
    const res = await API.get("/product/subcategories", { params: { category } });
    return res.data;
  } catch {
    return { success: false, subCategories: [] };
  }
};


// ================= ADMIN DASHBOARD =================

// Get admin stats
const getAdminStats = async () => {
  try {
    const res = await API.get("/admin/stats");
    return res.data;
  } catch (error) {
    return error.response?.data || {
      success: false,
      message: "Failed to fetch stats"
    };
  }
};

// Get detailed analytics
const getAnalytics = async (range = "month") => {
  try {
    const res = await API.get(`/admin/analytics?range=${range}`);
    return res.data;
  } catch (error) {
    return error.response?.data || {
      success: false,
      message: "Failed to fetch analytics"
    };
  }
};


// Get monthly revenue
const getMonthlyRevenue = async () => {
  try {
    const res = await API.get("/admin/monthly");
    return res.data;
  } catch (error) {
    return error.response?.data || {
      success: false,
      message: "Failed to fetch revenue"
    };
  }
};


// Get top products
const getTopProducts = async () => {
  try {
    const res = await API.get("/admin/top-products");
    return res.data;
  } catch (error) {
    return error.response?.data || {
      success: false,
      message: "Failed to fetch top products"
    };
  }
};


// Get recent orders
const getRecentOrders = async () => {
    try {
    const res = await API.get("/admin/recent-orders");
    return res.data;
    } catch (error) {
    return error.response?.data || {
        success: false,
        message: "Failed to fetch orders"
    };
    }
};

// ================= CART =================
const getCart = async () => {
  try {
    const res = await API.get("/cart");
    if (res.data.success) {
      setCart(res.data.cart);
    }
    return res.data;
  } catch (error) {
    return error.response?.data || { success: false, message: "Failed to fetch cart" };
  }
};

const addToCart = async (productId, quantity = 1, variant) => {
  try {
    const res = await API.post("/cart", { productId, quantity, variant });
    if (res.data.success) {
      setCart(res.data.cart);
    }
    return res.data;
  } catch (error) {
    return error.response?.data || { success: false, message: "Failed to add to cart" };
  }
};

const removeFromCart = async (productId, color, size) => {
  try {
    let url = `/cart/${productId}`;
    const params = new URLSearchParams();
    if (color) params.append('color', color);
    if (size) params.append('size', size);
    if (params.toString()) url += `?${params.toString()}`;
    
    const res = await API.delete(url);
    if (res.data.success) {
      setCart(res.data.cart);
    }
    return res.data;
  } catch (error) {
    return error.response?.data || { success: false, message: "Failed to remove from cart" };
  }
};

const updateCartQuantity = async (productId, quantity, variant) => {
  try {
    const res = await API.put("/cart/quantity", { productId, quantity, variant });
    if (res.data.success) {
      setCart(res.data.cart);
    }
    return res.data;
  } catch (error) {
    return error.response?.data || { success: false, message: "Failed to update quantity" };
  }
};

const placeOrder = async (data) => {
  try {
    const res = await API.post("/order/place", data);
    if (res.data.success) {
      setCart({ items: [], totalPrice: 0, totalItems: 0 });
    }
    return res.data;
  } catch (error) {
    return error.response?.data || { success: false, message: "Order failed" };
  }
};

const applyCoupon = async (code, total) => {
  try {
    const res = await API.post("/coupon/apply", { code, total });
    return res.data;
  } catch (error) {
    return error.response?.data || { success: false, message: "Invalid coupon" };
  }
};


// Get today stats
const getTodayStats = async () => {
  try {
    const res = await API.get("/admin/today");
    return res.data;
  } catch (error) {
    return error.response?.data || {
      success: false,
      message: "Failed to fetch today stats"
    };
  }
};


// Get all orders (admin)
const getAllOrders = async () => {
  try {
    const res = await API.get("/admin/orders");
    return res.data;
  } catch (error) {
    return error.response?.data || {
      success: false,
      message: "Failed to fetch orders"
    };
  }
};

// Get all products (admin)
const getAdminProducts = async (filters = {}) => {
  try {
    const queryParams = new URLSearchParams(filters).toString();
    const res = await API.get(`/admin/products?${queryParams}`);
    return res.data;
  } catch (error) {
    return error.response?.data || {
      success: false,
      message: "Failed to fetch products"
    };
  }
};


// Delete user (admin)
const deleteUser = async (userId) => {
  try {
    const res = await API.delete(`/admin/users/${userId}`);
    return res.data;
  } catch (error) {
    return error.response?.data || {
      success: false,
      message: "Failed to delete user"
    };
  }
};


    
    

// Review functions
const addReview = async (productId, formData) => {
  try {
    const res = await API.post(`/review/${productId}`, formData, {
      headers: { "Content-Type": "multipart/form-data" }
    });
    return res.data;
  } catch (error) {
    return error.response?.data || { success: false, message: "Failed" };
  }
};

// Browsing history functions
const trackActivity = async (activityData) => {
  try {
    const res = await API.post("/browse/track", activityData);
    return res.data;
  } catch (error) {
    console.error("Tracking error:", error);
    return { success: false };
  }
};

const getMyActivity = async () => {
  try {
    const res = await API.get("/browse/me");
    return res.data;
  } catch (error) {
    console.error("Fetch activity error:", error);
    return { success: false, data: [] };
  }
};

const getRecommendations = async () => {
    try {
        const res = await API.get("/recommend/recommend");
        return res.data;
    } catch (error) {
        console.error("Fetch recommendations error:", error);
        return { success: false, products: [] };
    }
};






// Order functions
const getMyOrders = async () => {
  try {
    const res = await API.get("/order/my");
    return res.data;
  } catch (error) {
    console.error("Fetch orders error:", error);
    return { success: false, orders: [] };
  }
};


// Address functions
const fetchAddresses = async () => {
    try {
        const res = await API.get("/address");
        if (res.data.success) {
            const list = res.data.list;
            setAddresses(list);
            
            // Only auto-select if nothing is currently selected in state OR localStorage
            const storedID = localStorage.getItem("selectedAddressID");
            
            if (!selectedAddressID && !storedID && list.length > 0) {
                // 1. Try Default Address
                const defaultAddress = list.find(a => a.isDefault);
                if (defaultAddress) {
                    setSelectedAddressID(defaultAddress._id);
                    localStorage.setItem("selectedAddressID", defaultAddress._id);
                } else {
                    // 2. Try Last Used Address from Orders
                    try {
                        const orderRes = await API.get("/order/my");
                        if (orderRes.data.success && orderRes.data.orders.length > 0) {
                            const lastOrder = orderRes.data.orders[0];
                            const lastAddr = lastOrder?.shippingAddress;
                            // Match by phone/street/pincode since IDs might be different if re-added
                            const matched = lastAddr ? list.find(a => 
                                a.phone === lastAddr.phone && 
                                a.street === lastAddr.street && 
                                a.pincode === lastAddr.pincode
                            ) : null;
                            if (matched) {
                                setSelectedAddressID(matched._id);
                                localStorage.setItem("selectedAddressID", matched._id);
                            } else {
                                // 3. Fallback to First Address
                                setSelectedAddressID(list[0]._id);
                                localStorage.setItem("selectedAddressID", list[0]._id);
                            }
                        } else {
                            // 3. Fallback to First Address
                            setSelectedAddressID(list[0]._id);
                            localStorage.setItem("selectedAddressID", list[0]._id);
                        }
                    } catch (e) {
                        // 3. Fallback to First Address
                        setSelectedAddressID(list[0]._id);
                        localStorage.setItem("selectedAddressID", list[0]._id);
                    }
                }
            } else if (storedID && !selectedAddressID) {
                // If we have it in localStorage but not in state yet (common on refresh)
                const exists = list.find(a => a._id === storedID);
                if (exists) {
                    setSelectedAddressID(storedID);
                }
            }
        }
        return res.data;
    } catch (error) {
        console.error("Fetch addresses error:", error);
        return { success: false, list: [] };
    }
};

const addAddress = async (formData) => {
    try {
        const res = await API.post("/address", formData);
        if (res.data.success) {
            await fetchAddresses();
            if (formData.isDefault) {
              setSelectedAddressID(res.data.address._id);
              localStorage.setItem("selectedAddressID", res.data.address._id);
            }
        }
        return res.data;
    } catch (error) {
        return error.response?.data || { success: false, message: "Failed to add address" };
    }
};

const updateAddress = async (id, formData) => {
    try {
        const res = await API.put(`/address/${id}`, formData);
        if (res.data.success) {
            await fetchAddresses();
        }
        return res.data;
    } catch (error) {
        return error.response?.data || { success: false, message: "Failed to update address" };
    }
};

const deleteAddress = async (id) => {
    try {
        const res = await API.delete(`/address/${id}`);
        if (res.data.success) {
            await fetchAddresses();
            if (selectedAddressID === id) {
                setSelectedAddressID(null);
                localStorage.removeItem("selectedAddressID");
            }
        }
        return res.data;
    } catch (error) {
        return error.response?.data || { success: false, message: "Failed to delete address" };
    }
};

    const getCategories = async () => {
        try {
            const res = await API.get("/product/nav-categories");
            if (res.data.success) {
                const navCats = res.data.navCategories;
                // For each nav category (gender or category), fetch its unique subcategories
                const enrichedCats = await Promise.all(navCats.map(async (cat) => {
                    const queryParam = cat.type === "gender" ? `gender=${cat.value}` : `category=${cat.value}`;
                    const subRes = await API.get(`/product/subcategories?${queryParam}`);
                    return {
                        ...cat,
                        subCategories: subRes.data.success ? subRes.data.subCategories : []
                    };
                }));
                setCategories(enrichedCats);
            }
        } catch (error) {
            console.error("Fetch categories error:", error);
        }
    };

    // Categories are loaded via /home bootstrap (with fallback in init)

    const value = {
    trendTypeData, truncateText, dealOfTheDay, newProducts, 
    currency, setCurrency, convertPrice, setIsShow, isShow,
    filteredData, setFilteredData, baseCategoryData, setBaseCategoryData,
    products, setProducts, fetchProducts,
    open, setOpen, user, login, register, logout, sendOtp, getProfile, loading, updateProfile,setUser,
    forgotPassword, getAllUsers, authLoading, blockUser, applySeller, getAllSellers, approveSeller,
    socket,
    // Active Deals & Mega Deal
    activeDeals, activeMegaDeal, fetchActiveMegaDeal,
    // Seller functions
    getSellerDashboard, getSellerAnalytics, addProduct, updateProduct, deleteProduct, 
    getAllProducts, getSingleProduct, getSellerProducts, getSellerOrders, updateOrderStatus, updateReturnStatus,
    getSellerProfile, updateSellerProfile, toggleProductStatus, getUniqueCategories, getUniqueSubCategories,
    // Browse & Review
    addReview, trackActivity, getMyActivity, getRecommendations,
    // Admin functions
    getAdminStats, getAnalytics, getMonthlyRevenue, getTopProducts, getRecentOrders, getTodayStats,
    getAllOrders, deleteUser, getAdminProducts,
    // Banner functions
    activeBanners, fetchActiveBanners, getBanners, createBanner, updateBanner, deleteBanner,
    
    // Advanced Tracking
    getInvoice: async (orderId) => {
       try {
         const res = await API.get(`/order/invoice/${orderId}`, {
           responseType: 'blob'
         });
         
         if (res.status === 200) {
           const blob = new Blob([res.data], { type: 'application/pdf' });
           const url = window.URL.createObjectURL(blob);
           return { success: true, url };
         }
         return { success: false };
       } catch (e) { 
         console.error("Invoice Download Error:", e);
         return { success: false }; 
       }
    },
    sendDeliveryOTP: async (orderId) => {
        try {
            const res = await API.post(`/order/delivery/otp/${orderId}`);
            return res.data;
        } catch (e) { return { success: false, message: e.response?.data?.message }; }
    },
    verifyDeliveryOrder: async (orderId, otp) => {
         try {
            const res = await API.post(`/order/delivery/verify/${orderId}`, { otp });
            return res.data;
        } catch (e) { return { success: false, message: e.response?.data?.message }; }
    },
    
    // Cart & Order
    cart, getCart, addToCart, removeFromCart, updateCartQuantity, placeOrder, applyCoupon, getMyOrders,

    bestSeller,
    fetchActiveDeals,

    // Wishlist functions
    wishlist,
    getWishlist,
    addToWishlist,
    removeFromWishlist,
    clearWishlist: async () => {
      try {
        await API.delete("/wishlist");
        setWishlist({ items: [] });
        return { success: true };
      } catch {
        return { success: false };
      }
    },
    
    // Deal functions
    createDeal: async (data) => {
      try {
        const res = await API.post("/deal/create", data);
        return res.data;
      } catch (error) {
        return error.response?.data || { success: false, message: "Failed" };
      }
    },
    getAllDeals: async () => {
      try {
        const res = await API.get("/deal/admin/all");
        return res.data;
      } catch (error) {
        return error.response?.data;
      }
    },
    deleteDeal: async (id) => {
      try {
        const res = await API.delete(`/deal/${id}`);
        return res.data;
      } catch (error) {
        return error.response?.data;
      }
    },
    
    // Mega Deal functions
    createMegaDeal: async (data) => {
      try {
        const res = await API.post("/megadeal/create", data);
        return res.data;
      } catch (error) {
        return error.response?.data || { success: false, message: "Failed" };
      }
    },
    getAllMegaDeals: async () => {
      try {
        const res = await API.get("/megadeal/admin/all");
        return res.data;
      } catch (error) {
        return error.response?.data;
      }
    },
    toggleMegaDealStatus: async (id) => {
      try {
        const res = await API.put(`/megadeal/${id}/toggle`);
        return res.data;
      } catch (error) {
        return error.response?.data;
      }
    },
    deleteMegaDeal: async (id) => {
      try {
        const res = await API.delete(`/megadeal/${id}`);
        return res.data;
      } catch (error) {
        return error.response?.data;
      }
    },
    
    // Coupon functions
    createCoupon: async (data) => {
      try {
        const res = await API.post("/coupon/create", data);
        return res.data;
      } catch (error) {
        return error.response?.data || { success: false, message: "Failed" };
      }
    },
    getAllCoupons: async () => {
      try {
        const res = await API.get("/coupon/admin/all");
        return res.data;
      } catch (error) {
        return error.response?.data;
      }
    },
    deleteCoupon: async (id) => {
      try {
        const res = await API.delete(`/coupon/${id}`);
        return res.data;
      } catch (error) {
        return error.response?.data;
      }
    },
    
    // Address export
    addresses, selectedAddressID, setSelectedAddressID, fetchAddresses, addAddress, updateAddress, deleteAddress,

    // Dynamic Categories
    categories, setCategories, getCategories
};

    return(
        <AppContext.Provider value={value}>
            {children}
        </AppContext.Provider>
    )
}