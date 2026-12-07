import { useContext } from "react";
import { Navigate } from "react-router-dom";
import { AppContext } from "../context/AppContext";
import Preloader from "../components/common/Preloader";

const SellerRoute = ({ children }) => {
  
  const { user, authLoading } = useContext(AppContext);

  if (authLoading) {
    return <Preloader />;
  }

  if (!user) {
    return <Navigate to="/" replace />;
  }

  if (user.role !== "seller") {
    return <Navigate to="/" replace />;
  }

  return children;
};

export default SellerRoute;
