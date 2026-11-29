import React from 'react';
import App from './App.tsx'
import './index.css'
import {createRoot} from "react-dom/client";
import {PaginationProvider} from "./contexts/paginationProvider.tsx";
import {SnackbarProvider} from "./contexts/snackbarProvider.tsx";
import {Auth0Provider} from "@auth0/auth0-react";

const root = createRoot(document.getElementById("root")!);

async function start() {
    const response = await fetch("/auth-config.json", { cache: "no-store" });
    if (!response.ok) throw new Error("Auth configuration unavailable");
    const { domain, clientId, audience } = await response.json();
    if (![domain, clientId, audience].every(value => typeof value === "string" && value.trim())) {
        throw new Error("Incomplete Auth0 configuration");
    }

    root.render(
        <React.StrictMode>
            <Auth0Provider
                domain={domain}
                clientId={clientId}
                authorizationParams={{
                    redirect_uri: window.location.origin,
                    audience
                }}
                cacheLocation="localstorage"
                useRefreshTokens={true}
            >
                <PaginationProvider>
                    <SnackbarProvider>
                        <App/>
                    </SnackbarProvider>
                </PaginationProvider>
            </Auth0Provider>
        </React.StrictMode>
    );
}

start().catch(() => {
    root.render(<p role="alert">No se pudo cargar la configuración de inicio de sesión.</p>);
});
