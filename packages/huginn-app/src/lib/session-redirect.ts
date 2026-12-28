type SessionRedirect = {
   pathname: string;
   requiresAuth: boolean;
};

export function getSessionRedirect(): SessionRedirect | null {
   const redirect = sessionStorage.getItem("redirect");
   return redirect ? JSON.parse(redirect) : null;
}

export function saveAuthenticatedRedirect(pathname: string) {
   sessionStorage.setItem("redirect", JSON.stringify({ pathname, requiresAuth: true }));
}
