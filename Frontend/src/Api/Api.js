import axios from "axios";


const API = axios.create({
  baseURL: import.meta.env.VITE_BACKEND_URL || "http://localhost:5000/api",
  withCredentials: true,
});


/* ================================
   Request Interceptor
================================ */
API.interceptors.request.use(
  (config) => {

    const token = localStorage.getItem("token");

    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }

    return config;
  },
  (error) => Promise.reject(error)
);


/* ================================
   Response Interceptor
================================ */
API.interceptors.response.use(

  (response) => response,

  (error) => {

    if (error.response) {

      const status = error.response.status;
      const message = error.response.data?.message;


      // ✅ Logout when token is invalid / expired / blocked
      if (
        (status === 401 &&
          (
            message === "Invalid token" ||
            message === "Session expired. Please login again." ||
            message === "User not found"
          )) ||
        (status === 403 && message === "Account blocked")
      ) {

        localStorage.removeItem("token");

        const protectedPrefixes = ["/admin", "/seller", "/profile", "/orders", "/checkout", "/cart", "/wishlist"];
        if (protectedPrefixes.some((p) => window.location.pathname.startsWith(p))) {
          window.location.href = "/";
        }
      }




    } else {



    }

    return Promise.reject(error);
  }
);



export default API;
