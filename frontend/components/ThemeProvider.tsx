"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";

type Theme = "dark" | "light";

interface ThemeContextType {
    theme: Theme;
    setTheme: (nextTheme: Theme) => void;
    toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

function applyDocumentTheme(nextTheme: Theme) {
    const root = document.documentElement;
    if (nextTheme === "dark") {
        root.classList.add("dark");
    } else {
        root.classList.remove("dark");
    }
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
    const [theme, setThemeState] = useState<Theme>("light");

    // On mount, restore explicit dark preference only; default to light theme
    useEffect(() => {
        const storedTheme = localStorage.getItem("theme");
        const resolvedTheme: Theme = storedTheme === "dark" ? "dark" : "light";
        applyDocumentTheme(resolvedTheme);
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setThemeState(resolvedTheme);
        if (storedTheme !== "dark" && storedTheme !== "light") {
            localStorage.setItem("theme", "light");
        }
    }, []);

    const setTheme = useCallback((nextTheme: Theme) => {
        applyDocumentTheme(nextTheme);
        localStorage.setItem("theme", nextTheme);
        setThemeState(nextTheme);
    }, []);

    const toggleTheme = useCallback(() => {
        setThemeState((prevTheme) => {
            const nextTheme: Theme = prevTheme === "dark" ? "light" : "dark";
            applyDocumentTheme(nextTheme);
            localStorage.setItem("theme", nextTheme);
            return nextTheme;
        });
    }, []);

    return (
        <ThemeContext.Provider value={{ theme, setTheme, toggleTheme }}>
            {children}
        </ThemeContext.Provider>
    );
}

export function useTheme() {
    const context = useContext(ThemeContext);
    if (context === undefined) {
        throw new Error("useTheme must be used within a ThemeProvider");
    }
    return context;
}
