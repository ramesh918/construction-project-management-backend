in this file /Users/rameshnaidu/MyProjects/aws-cdk-project/construction-project-management-backend/buildtrack/services/projects-service/src/routes/projects.ts

in the get project call there is  problem

I want only projects list, I am getting workers list as well,

I am getting like this,

```JSON
{
	"success": true,
	"data": [
		{
			"PK": "WORKER#233b58a6-f3ec-4842-b0b6-56bfa77b64fb",
			"createdAt": "2026-12-06T07:25:52.559Z",
			"dailyWage": 950,
			"id": "233b58a6-f3ec-4842-b0b6-56bfa77b64fb",
			"isActive": true,
			"name": "Ramesh Kumar",
			"phone": "+91-9876543210",
			"role": "Mason",
			"SK": "PROFILE"
		},
		{
			"PK": "PROJECT#a3983da5-047a-43a2-bc2a-346674ae585a",
			"budget": 150000,
			"createdAt": "2026-11-10T17:36:50.105Z",
			"description": "Biuld 2 floors wonderful villa in somarajapuram",
			"documents": [
				{
					"category": "contract",
					"contentType": "application/pdf",
					"fileName": "Dummy_Construction_Contract_G+9_Riverside_Srikakulam.pdf",
					"key": "project-documents/a3983da5-047a-43a2-bc2a-346674ae585a/2f96d325-cedc-4adc-92e9-cac5f0ce9ba4-Dummy_Construction_Contract_G_9_Riverside_Srikakulam.pdf",
					"uploadedAt": "2026-11-25T13:06:08.654Z"
				}
			],
			"endDate": "2029-07-08",
			"id": "a3983da5-047a-43a2-bc2a-346674ae585a",
			"location": "Srikakulam",
			"name": "My Dream Home",
			"startDate": "2026-11-08",
			"status": "Planning",
			"updatedAt": "2026-11-27T16:58:14.630Z",
			"SK": "PROFILE"
		}
	],
	"count": 2
}
```

please tell me how to fix this issue
