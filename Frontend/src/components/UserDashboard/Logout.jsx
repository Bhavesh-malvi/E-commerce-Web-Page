import { useContext, useEffect } from "react";
import { AppContext } from "../../context/AppContext";

const Logout = () => {
  const { logout } = useContext(AppContext);

  useEffect(() => {
    const doLogout = async () => {
      await logout();
      window.location.href = "/";
    };
    doLogout();
  }, [logout]);

  return <p>Logging out...</p>;
};

export default Logout;
