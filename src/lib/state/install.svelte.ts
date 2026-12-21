interface InstallPrompt extends Event {
	prompt(): Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export const install = $state({
	installed: false,
	platform: 'other' as 'ios' | 'android' | 'other',
	prompt: null as InstallPrompt | null,
});

export function watchInstallation() {
	const standalone = window.matchMedia('(display-mode: standalone)');
	const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
		(navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
	install.platform = ios ? 'ios' : /Android/i.test(navigator.userAgent) ? 'android' : 'other';
	function updateDisplay() {
		install.installed = standalone.matches || ('standalone' in navigator && navigator.standalone === true);
	}
	function capture(event: Event) {
		event.preventDefault();
		install.prompt = event as InstallPrompt;
	}
	function installed() {
		install.prompt = null;
		install.installed = true;
	}
	updateDisplay();
	standalone.addEventListener('change', updateDisplay);
	window.addEventListener('beforeinstallprompt', capture);
	window.addEventListener('appinstalled', installed);
	return () => {
		standalone.removeEventListener('change', updateDisplay);
		window.removeEventListener('beforeinstallprompt', capture);
		window.removeEventListener('appinstalled', installed);
	};
}

export async function requestInstallation() {
	const event = install.prompt;
	if (!event) return;
	install.prompt = null;
	try {
		if ((await event.prompt()).outcome === 'accepted') install.installed = true;
	} catch {
		// Expired prompts fall back to the browser menu instructions.
	}
}
