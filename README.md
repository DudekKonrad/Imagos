# Imagos

Transfer selected photos from an iPhone to a Windows PC over your private Wi-Fi. Photos go directly from Safari on the iPhone to the local Imagos server on the computer; nothing is sent to the internet.

## Get started

1. Install Python 3 on Windows if it is not already installed.
2. Double-click `start.bat` and leave its window open.
3. If Windows Firewall asks, allow Python on **private networks** only.
4. On the computer, choose the save folder in Imagos. The default is your Pictures\Imagos folder.
5. Connect your iPhone and PC to the same Wi-Fi network. On your iPhone, open the `/phone` address shown in the server window, enter the pairing code shown on the computer, then choose photos from the iPhone Photo Library and send them.

If more than one network address is listed, use the address for the Wi-Fi network shared by both devices. A pairing code is required before photos can be sent. Existing files are kept; a number is added to a filename when needed.

## Important

Imagos is a small local web app, not an iPhone USB importer. A browser page on Windows cannot reliably browse the iPhone's USB photo storage directly. This version transfers iPhone → PC over the same Wi-Fi. For iPhone cable transfers, use Windows Photos or File Explorer's iPhone import instead.

The iPhone chooses photos in its own Photo Library picker. HEIC files can be transferred as-is; whether the browser can show a thumbnail depends on iOS/browser support.

## Privacy

Imagos serves its web pages on this PC and the local Wi-Fi only. It has no cloud service, external resources, analytics, or accounts. The random six-digit pairing code is shown on the PC and is required for every upload. Choose a trusted private network, and close the server window when you're finished.
